"use client";

import { useState, useEffect, useCallback, useRef, createContext, useContext, createElement } from "react";
import type { ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { FavoriteSpot, UserProfile } from "@/types";
import { KITE_LOCATIONS, KITE_SPOTS } from "@/lib/spots-data";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { ProfileRow, rowToProfile, profileToRow } from "@/lib/profile-schema";
import {
  PROFILE_STORAGE_KEY,
  hasSupabaseAuthCookie,
  markProfileCacheOwner,
  profileCacheOwner,
  releaseAccountProfileCache,
} from "@/lib/profile-cache";

const STORAGE_KEY = PROFILE_STORAGE_KEY;
const PROFILE_CHANGE_EVENT = "kite:profile-changed";
const DEBOUNCE_MS = 600;

export const DEFAULT_PROFILE: UserProfile = {
  completedAt: null,
  name: "",
  avatarUrl: "",
  skillLevel: "intermediate",
  bio: "",
  homeBase: "",
  homeAirport: "",
  email: "",
  phone: "",
  weightKg: null,
  notifications: {
    channels: ["email"],
    watchSpotIds: [],
    watchAirport: "",
    windThresholdKts: 18,
    windThresholdPct: 60,
    maxFlightPriceUsd: null,
    alertWind: false,
    alertFlight: false,
    alertWindValue: false,
    minWindValueStars: 4.0,
  },
  favoriteSpots: [],
  gear: [],
  preferences: {
    currency: null,
    windSpeedUnit: "knots",
  },
};

// Back-compat: favoriteSpots used to be [{ spotId, rating, note, visitedAt }].
function migrateFavorite(raw: Partial<FavoriteSpot> & { spotId?: string }): FavoriteSpot {
  if (raw.city) {
    return {
      city: raw.city,
      country: raw.country ?? "",
      spotId: raw.spotId,
      rating: raw.rating ?? 5,
      note: raw.note ?? "",
      visitedAt: raw.visitedAt ?? new Date().toISOString().slice(0, 10),
    };
  }
  const spot = raw.spotId ? KITE_SPOTS.find((s) => s.id === raw.spotId) : undefined;
  const loc = spot ? KITE_LOCATIONS.find((l) => l.slug === spot.locationSlug) : undefined;
  const city =
    loc?.name ??
    (spot?.locationSlug
      ? spot.locationSlug
          .split("-")
          .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
          .join(" ")
      : spot?.name ?? "");
  return {
    city,
    country: spot?.country ?? "",
    spotId: raw.spotId,
    rating: raw.rating ?? 5,
    note: raw.note ?? "",
    visitedAt: raw.visitedAt ?? new Date().toISOString().slice(0, 10),
  };
}

const MIN_AVATAR_BYTES = 500;
function isUsableAvatar(url: string | undefined): boolean {
  if (!url) return false;
  if (!url.startsWith("data:image/")) return true;
  return url.length >= MIN_AVATAR_BYTES;
}

function readLocalProfile(): UserProfile {
  if (typeof window === "undefined") return DEFAULT_PROFILE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    // Merge in the :local key written by the old code (name/bio/phone stored
    // separately when user was authenticated). This handles existing users who
    // have data in that key before the migration to full-DB storage.
    let localOverrides: Partial<UserProfile> = {};
    try {
      const localRaw = localStorage.getItem(STORAGE_KEY + ":local");
      if (localRaw) localOverrides = JSON.parse(localRaw) as Partial<UserProfile>;
    } catch {}
    // Restore cached data: avatar (not stored in DB).
    try {
      const avatarRaw = localStorage.getItem(STORAGE_KEY + ":avatar");
      if (avatarRaw?.startsWith("data:")) localOverrides.avatarUrl = avatarRaw;
    } catch {}

    if (!raw && !Object.keys(localOverrides).length) return DEFAULT_PROFILE;
    const parsed = raw ? (JSON.parse(raw) as Partial<UserProfile>) : {};
    const merged = { ...parsed, ...localOverrides };
    const inferredCompletedAt =
      merged.completedAt ??
      (merged.homeAirport && merged.email ? new Date().toISOString() : null);
    return {
      ...DEFAULT_PROFILE,
      ...merged,
      completedAt: inferredCompletedAt,
      avatarUrl: isUsableAvatar(merged.avatarUrl) ? merged.avatarUrl! : "",
      notifications: { ...DEFAULT_PROFILE.notifications, ...(merged.notifications ?? {}) },
      favoriteSpots: (merged.favoriteSpots ?? []).map(migrateFavorite),
      gear: merged.gear ?? [],
      preferences: { ...DEFAULT_PROFILE.preferences, ...(merged.preferences ?? {}) },
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

function hasLocalData(p: UserProfile): boolean {
  return !!(p.completedAt || p.homeAirport || p.email || p.favoriteSpots.length > 0);
}

// Supabase is the source of truth for all fields. Two LS-wins exceptions:
//  1. data: avatar — never written to DB (large blob).
//  2. Identity fields (display_name, home_base, bio, phone) that were added to
//     the DB in migration 009 — existing rows have NULL; take LS values until
//     the user saves from any authenticated session.
function mergeLocalInto(sbProfile: UserProfile, ls: UserProfile): UserProfile {
  const merged = { ...sbProfile };
  if (!merged.avatarUrl && ls.avatarUrl?.startsWith("data:")) {
    merged.avatarUrl = ls.avatarUrl;
  }
  // Migration 009 backfill: pull LS identity values when DB row has nulls.
  if (!merged.name && ls.name) merged.name = ls.name;
  if (!merged.bio && ls.bio) merged.bio = ls.bio;
  if (!merged.homeBase && ls.homeBase) merged.homeBase = ls.homeBase;
  if (!merged.phone && ls.phone) merged.phone = ls.phone;
  // Race-condition guard: when a realtime UPDATE payload fires while a save
  // is still in-flight, the DB row can be transiently empty for arrays the
  // user has just populated locally. Preferring LS when DB is empty stops
  // the realtime event from wiping unsaved gear/favoriteSpots.
  if (!merged.favoriteSpots.length && ls.favoriteSpots.length) {
    merged.favoriteSpots = ls.favoriteSpots;
  }
  if (!merged.gear.length && ls.gear.length) {
    merged.gear = ls.gear;
  }
  return merged;
}

// Avatar uploads now happen SERVER-SIDE in /api/profile/save (service role),
// not via the browser client — the client had no reliable session, so storage
// uploads failed silently and avatars never persisted. The client just sends
// the data: URL as `avatar_data_url` in the save body; the route uploads it.

// Internal controller — holds ALL profile state + effects. Runs exactly once,
// inside ProfileProvider. Every component reads the SAME instance via the
// useProfile() context hook below, so there are no longer N independent
// useProfile instances racing each other (the root cause of the auth-bounce,
// the localStorage-only saves, and the post-login "only avatar shows" display
// bug). One auth resolution, one load, one debounced save, one shared state.
function useProfileController() {
  const [profile, setProfileState] = useState<UserProfile>(DEFAULT_PROFILE);
  const [mounted, setMounted] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // CRITICAL: also expose the authenticated user as state so consumers
  // (ProfileClient, RequireProfile) can gate render on it WITHOUT going
  // through useAuth — useAuth's onAuthStateChange races and stray events
  // can flip user=null even after a successful signin. /api/profile/load
  // is the deterministic source of truth: server reads HTTP cookies,
  // service-role returns user.id. If that succeeded, the user IS authed.
  const [user, setUser] = useState<User | null>(null);

  const profileRef = useRef<UserProfile>(DEFAULT_PROFILE);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authedUserRef = useRef<User | null>(null);
  // Synchronous mirror of `mounted`, flipped by markMounted() in the SAME tick
  // as setMounted(true) — NOT via an effect, which would lag a React commit
  // behind and leave the 3s safety net reading a stale false. The net checks
  // mountedRef so it fires only when the UI is genuinely still unresolved,
  // never double-loading a path that already completed (authed, signed-out,
  // or anonymous). Every resolution path must mount via markMounted(), never
  // setMounted(true) directly, or the gate goes stale.
  const mountedRef = useRef(false);
  const markMounted = useCallback(() => {
    mountedRef.current = true;
    setMounted(true);
  }, []);

  // ─── Profile write (debounced) ──────────────────────────────────────────
  // ARCHITECTURE NOTE: writes go through /api/profile/save, NOT directly
  // through the singleton supabase client. Reason: the singleton's in-memory
  // session state can be empty (browser cookie blind spots, race conditions,
  // privacy-browser quirks) even when the HTTP cookies are valid. That means
  // .from("profiles").upsert(...) calls go out anonymous, RLS rejects them,
  // and we get silent failures. The route reads HTTP cookies, validates the
  // user, and writes with service role — bulletproof regardless of what the
  // browser client thinks its session is.
  // SERVER-AUTHORITATIVE SAVE. Always POST to /api/profile/save. The route
  // validates auth from the HTTP cookie (which the browser sends on every
  // request, even in Brave/Arc where JS can't read it) and writes via service
  // role. We do NOT gate on a client-side `authedUserRef` here — that ref
  // depends on getSession/onAuthStateChange, which race per-component and were
  // the reason saves silently went to localStorage while the user was signed
  // in. Outcomes:
  //   200 → saved to DB
  //   401 → genuinely not signed in (anonymous onboarding) → keep in LS
  //   other → surface a real error
  const scheduleSave = useCallback((p: UserProfile) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      // Avatar (possibly a data: URL) is uploaded SERVER-SIDE by the route via
      // the service role — the old browser-client storage upload failed
      // silently because the client had no session, which is why avatars never
      // persisted. We just send the data URL; the route returns the public URL.
      const uid = authedUserRef.current?.id;
      const row = profileToRow(uid ?? "", p);
      if (!row.email && p.email) row.email = p.email;
      // profileToRow drops data: URLs from avatar_url, so send the raw data URL
      // alongside the row; the route uploads it via service role and sets the
      // resulting https:// URL on the persisted row.
      const body: Record<string, unknown> = { ...row };
      if (p.avatarUrl?.startsWith("data:")) body.avatar_data_url = p.avatarUrl;
      try {
        const res = await fetch("/api/profile/save", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.status === 401) {
          // Not signed in server-side — anonymous user. Persist locally; this
          // LS copy migrates to the DB on the next authenticated load.
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch {}
          setSavedAt(Date.now());
          return;
        }
        if (res.ok) {
          // Server may have swapped a data: avatar for an https:// storage URL.
          // Reflect that back into state + drop the bulky LS copy.
          const saved = (await res.json().catch(() => ({}))).profile as ProfileRow | undefined;
          const newAvatar = saved?.avatar_url;
          if (newAvatar && !newAvatar.startsWith("data:") && newAvatar !== p.avatarUrl) {
            setProfileState((prev) => ({ ...prev, avatarUrl: newAvatar }));
            profileRef.current = { ...profileRef.current, avatarUrl: newAvatar };
            try { localStorage.removeItem(STORAGE_KEY + ":avatar"); } catch {}
          }
          setSavedAt(Date.now());
          return;
        }
        // Non-OK, non-401 → real server error.
        const errBody = await res.json().catch(() => ({}));
        console.error("[profile save] /api/profile/save failed:", res.status, errBody);
        setNotice(`Save failed: ${errBody.error ?? `HTTP ${res.status}`}. Try again.`);
      } catch (err) {
        // Network failure — keep an LS copy so edits aren't lost.
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch {}
        console.error("[profile save] network error:", err);
        setNotice("Save failed: network error. Check your connection.");
      }
    }, DEBOUNCE_MS);
  }, []);

  // ─── Load profile via server route + merge LS local-only fields ─────────
  const loadAuthedProfile = useCallback(
    async (user: User) => {
      // Another account's cache must never migrate or merge into this one.
      try { releaseAccountProfileCache(localStorage, user.id); } catch {}
      const ls = readLocalProfile();

      // Server route validates auth via cookies and reads via service role —
      // bypasses every browser-client-session-state failure mode.
      let data: ProfileRow | null = null;
      try {
        // Bounded so a stalled fetch can't leave the UI unresolved — on abort
        // the catch below falls back to localStorage and markMounted().
        const res = await fetch("/api/profile/load", {
          credentials: "include",
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          console.error("[profile load] /api/profile/load failed:", res.status);
          setProfileState(ls);
          profileRef.current = ls;
          markMounted();
          return;
        }
        const json = await res.json();
        data = (json.profile as ProfileRow | null) ?? null;
      } catch (err) {
        console.error("[profile load] network error:", err);
        setProfileState(ls);
        profileRef.current = ls;
        markMounted();
        return;
      }

      if (!data) {
        // New user — migrate LS if it has meaningful data
        const profileToMigrate = hasLocalData(ls) ? ls : { ...DEFAULT_PROFILE, email: user.email ?? "" };
        const row = profileToRow(user.id, profileToMigrate);
        row.email = user.email ?? "";

        let saved: ProfileRow | null = null;
        try {
          const res = await fetch("/api/profile/save", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(row),
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            console.error("[profile load] initial save failed:", res.status, errBody);
            setNotice(`Couldn't save profile: ${errBody.error ?? `HTTP ${res.status}`}. Try signing out and back in.`);
            setProfileState(profileToMigrate);
            profileRef.current = profileToMigrate;
            markMounted();
            return;
          }
          const json = await res.json();
          saved = (json.profile as ProfileRow | null) ?? null;
        } catch (err) {
          console.error("[profile load] initial save network error:", err);
          setProfileState(profileToMigrate);
          profileRef.current = profileToMigrate;
          markMounted();
          return;
        }

        const loaded = saved
          ? mergeLocalInto(rowToProfile(saved), ls)
          : profileToMigrate;

        if (hasLocalData(ls)) {
          try { localStorage.removeItem(STORAGE_KEY); } catch {}
          setNotice("Your profile has been saved to your account.");
        }

        setProfileState(loaded);
        profileRef.current = loaded;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded));
          markProfileCacheOwner(localStorage, user.id);
        } catch {}
      } else {
        // Existing Supabase profile — Supabase wins for DB fields
        const dbRow = data as ProfileRow;
        const loaded = mergeLocalInto(rowToProfile(dbRow), ls);

        // Migration 009 backfill: if the DB row is missing identity fields
        // (columns were added with NULL for existing rows) but LS has them,
        // push them up now so every future sign-in on any device sees the
        // complete profile. Only fires once — next load the DB has the data.
        if (!dbRow.display_name && !dbRow.home_base && (ls.name || ls.homeBase)) {
          scheduleSave(loaded);
        }

        if (hasLocalData(ls) && ls.completedAt) {
          try { localStorage.removeItem(STORAGE_KEY); } catch {}
          setNotice("Loaded your account profile.");
        }

        setProfileState(loaded);
        profileRef.current = loaded;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded));
          markProfileCacheOwner(localStorage, user.id);
        } catch {}
      }

      markMounted();
    },
    [scheduleSave, markMounted]
  );

  // ─── Realtime cross-tab/device sync ─────────────────────────────────────
  const subscribeRealtime = useCallback(
    (userId: string) => {
      const supabase = createBrowserSupabaseClient();
      if (!supabase) return () => {};

      const refreshFromSupabase = async () => {
        const { data } = await supabase
          .from("profiles")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle();
        if (!data) return;
        const ls = readLocalProfile();
        const updated = mergeLocalInto(rowToProfile(data as ProfileRow), ls);
        setProfileState(updated);
        profileRef.current = updated;
      };

      const channel = supabase
        .channel(`profile:${userId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "profiles", filter: `user_id=eq.${userId}` },
          (payload) => {
            const ls = readLocalProfile();
            const updated = mergeLocalInto(rowToProfile(payload.new as ProfileRow), ls);
            // Ignore if this update came from us (within debounce window)
            if (JSON.stringify(updated) === JSON.stringify(profileRef.current)) return;
            setProfileState(updated);
            profileRef.current = updated;
          }
        )
        .subscribe((status) => {
          if (status === "CHANNEL_ERROR") {
            // Realtime unavailable — refresh on tab focus as fallback
            window.addEventListener("focus", refreshFromSupabase, { once: true });
          }
        });

      return () => {
        supabase.removeChannel(channel);
      };
    },
    []
  );

  // ─── Auth state listener — drives the mode switch ───────────────────────
  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      const ls = readLocalProfile();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no-env public pages: localStorage isn't available during SSR; hydrate the anonymous profile on mount instead of throwing in createBrowserClient.
      setProfileState(ls);
      profileRef.current = ls;
      markMounted();
      const refresh = () => {
        const next = readLocalProfile();
        profileRef.current = next;
        setProfileState(next);
      };
      const onStorage = (e: StorageEvent) => {
        if (e.key === STORAGE_KEY) refresh();
      };
      window.addEventListener(PROFILE_CHANGE_EVENT, refresh);
      window.addEventListener("storage", onStorage);
      return () => {
        window.removeEventListener(PROFILE_CHANGE_EVENT, refresh);
        window.removeEventListener("storage", onStorage);
      };
    }

    const browser = supabase;

    // Paint cached profile immediately so reload does not flash empty state
    // or a false "complete your profile" nag while cookie auth resolves.
    // An account cache without an auth cookie belongs to a session that has
    // already ended; resolution below clears it, so don't paint it first.
    const cachedProfile = readLocalProfile();
    const cacheIsStaleAccount =
      profileCacheOwner(localStorage) !== null &&
      !hasSupabaseAuthCookie(document.cookie);
    if (hasLocalData(cachedProfile) && !cacheIsStaleAccount) {
      setProfileState(cachedProfile);
      profileRef.current = cachedProfile;
    }

    let cleanupRealtime: (() => void) | undefined;
    // User whose profile load already started on this mount. SIGNED_IN fires
    // for the same user when the initial resolution primes the session; a
    // second /api/profile/load for that user only re-renders the same data.
    let profileLoadUserId: string | null = null;
    // Set on unmount. Checked after every await in the async resolution paths
    // below so a late-resolving fetch can't call state setters or subscribe to
    // realtime after this effect has torn down.
    let disposed = false;

    // Safety net — if the browser gotrue client hangs (its getSession/
    // setSession calls are guarded by a navigator Web Lock that can deadlock
    // under multi-tab contention), the normal resolution never completes. After
    // 3s, recover the real profile via the cookie-authed server routes, which
    // are plain fetches and cannot hang on the lock. Only fall back to empty
    // localStorage if the user genuinely isn't authed — the old version always
    // rendered empty here, which surfaced as "logged in but profile gone".
    const mountedFallback = setTimeout(() => {
      // Only act if the normal resolution is still stuck (gotrue hung). If it
      // already mounted — authed, signed-out, or anonymous — do nothing.
      if (mountedRef.current) return;
      (async () => {
        try {
          // Bounded: the net's whole job is to guarantee the UI unblocks. A
          // hung fetch here would defeat that, so abort it and fall through to
          // the localStorage path below.
          const meRes = await fetch("/api/auth/me", {
            credentials: "include",
            signal: AbortSignal.timeout(4000),
          });
          const me = (await meRes.json().catch(() => ({}))) as { user?: User | null };
          // Re-check: the normal path may have finished while /api/auth/me was
          // in flight (or the effect unmounted). If so, leave it alone.
          if (disposed || mountedRef.current) return;
          if (me?.user) {
            authedUserRef.current = me.user;
            setUser(me.user);
            profileLoadUserId = me.user.id;
            await loadAuthedProfile(me.user);
            if (disposed) return;
            // Cleanup-before-subscribe so a late-completing normal path can't
            // leave two live realtime channels.
            cleanupRealtime?.();
            cleanupRealtime = subscribeRealtime(me.user.id);
            return;
          }
        } catch {
          // /api/auth/me unreachable — fall through to the localStorage path.
        }
        if (disposed || mountedRef.current) return;
        const ls = readLocalProfile();
        setProfileState(ls);
        profileRef.current = ls;
        markMounted();
      })();
    }, 3000);

    // Resolve the initial user once at mount, mirroring useAuth's pattern.
    // Browser supabase client can fail to read the session from cookies in
    // privacy browsers (Brave) or under race conditions during sign-in flow.
    // In those cases `onAuthStateChange` would fire INITIAL_SESSION with
    // user=null, useProfile would treat the user as anonymous, and every
    // "Save" would land in localStorage instead of Supabase — exactly the
    // failure mode where you signed in, saved everything, and the profiles
    // table stayed empty.
    //
    // /api/auth/me validates the session server-side via HTTP cookies
    // (which middleware can always read), so it works regardless of what
    // the browser client can see.
    // gotrue's getSession/setSession acquire a navigator Web Lock
    // (lock:sb-<ref>-auth-token). Under multi-tab contention — or when a prior
    // page abandoned a setSession mid-flight (LoginClient races it against a 2s
    // ceiling then navigates) — that lock can deadlock and the call hangs
    // forever. An unbounded `await` there strands the whole resolution: neither
    // the authed load nor the /api/auth/me fallback ever runs, the 3s safety
    // net fires, and an authed user with a full DB row sees an empty profile +
    // "complete profile" banner. Bounding every gotrue call guarantees we
    // always reach the cookie-authed fallback, which is a plain fetch and
    // cannot hang on the lock.
    const GOTRUE_TIMEOUT_MS = 1500;
    const withTimeout = <T>(p: Promise<T>, onTimeout: T): Promise<T> =>
      Promise.race([
        p,
        new Promise<T>((resolve) => setTimeout(() => resolve(onTimeout), GOTRUE_TIMEOUT_MS)),
      ]);
    const primeSession = (access_token: string, refresh_token: string) =>
      withTimeout(
        browser.auth
          .setSession({ access_token, refresh_token })
          .then(() => undefined)
          .catch(() => undefined),
        undefined,
      );

    async function resolveInitialUser(): Promise<User | null> {
      try {
        const got = await withTimeout(
          browser.auth.getSession(),
          { data: { session: null }, error: null } as Awaited<ReturnType<typeof browser.auth.getSession>>,
        );
        const session = got?.data?.session ?? null;
        if (session?.user) {
          // getSession() can return a valid session from storage without the
          // in-memory state being primed for subsequent PostgREST calls.
          // Re-apply setSession so the postgrest client's accessToken getter
          // sees the token (bounded so it can't hang either).
          if (session.access_token && session.refresh_token) {
            await primeSession(session.access_token, session.refresh_token);
          }
          return session.user;
        }
      } catch {}
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        const json = await res.json();
        const serverUser = (json.user as User | null) ?? null;
        if (serverUser && json.access_token && json.refresh_token) {
          await primeSession(json.access_token, json.refresh_token);
        }
        return serverUser;
      } catch {
        return null;
      }
    }

    const applySignedOutLocalProfile = () => {
      // Abort any pending Supabase write
      if (debounceRef.current) clearTimeout(debounceRef.current);
      cleanupRealtime?.();

      // Fall back to LS immediately. markMounted() also flips mountedRef, so
      // the 3s safety net won't later re-fetch and flip the UI back to authed.
      // The signed-out view must not inherit the previous account's cache.
      try { releaseAccountProfileCache(localStorage, null); } catch {}
      const ls = readLocalProfile();
      profileLoadUserId = null;
      authedUserRef.current = null;
      setUser(null);
      setProfileState(ls);
      profileRef.current = ls;
      markMounted();
    };

    (async () => {
      const user = await resolveInitialUser();
      if (disposed) return;
      if (!user) {
        // Genuinely unauthed (including post-logout, cookies already gone).
        // Do NOT wait for onAuthStateChange SIGNED_OUT — it may never fire
        // if the browser client never primed a session — or the 3s safety
        // net. That delay is what made the homepage still look signed-in.
        applySignedOutLocalProfile();
        return;
      }
      // The 3s net may have recovered already if this path was slow; don't
      // double-load or double-subscribe over it.
      if (mountedRef.current) return;
      authedUserRef.current = user;
      setUser(user);  // <-- expose as state so consumers can gate render
      profileLoadUserId = user.id;
      await loadAuthedProfile(user);
      if (disposed) return;
      cleanupRealtime?.();
      cleanupRealtime = subscribeRealtime(user.id);
    })();

    const { data: { subscription } } = browser.auth.onAuthStateChange(async (event, session) => {
      // INITIAL_SESSION is owned by resolveInitialUser above (with server
      // fallback). Skipping here prevents a race where INITIAL_SESSION fires
      // with user=null in a privacy browser and wipes out a profile we just
      // loaded via /api/auth/me.
      if (event === "INITIAL_SESSION") return;

      if (event === "SIGNED_OUT") {
        applySignedOutLocalProfile();
        return;
      }
      // Ignore stray null-session events (refresh races, lock contention).
      // Only SIGNED_OUT above clears an established session, so the user
      // ref/state must not be touched before this check.
      const user = session?.user ?? null;
      if (!user) return;
      authedUserRef.current = user;
      setUser(user);

      // INITIAL_SESSION already returned early above; SIGNED_IN is the only
      // remaining authed-event we react to here (TOKEN_REFRESHED keeps the
      // same user and doesn't need a profile reload).
      if (event === "SIGNED_IN") {
        if (!shouldLoadProfileOnSignedIn(user.id, profileLoadUserId)) return;
        profileLoadUserId = user.id;
        await loadAuthedProfile(user);
        // Cleanup-before-subscribe: a stray re-fire (e.g. a late-completing
        // setSession) must not leave a second live channel behind.
        cleanupRealtime?.();
        cleanupRealtime = subscribeRealtime(user.id);
      }

    });

    return () => {
      disposed = true;
      clearTimeout(mountedFallback);
      subscription.unsubscribe();
      cleanupRealtime?.();
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [loadAuthedProfile, subscribeRealtime, markMounted]);

  // ─── setProfile ─────────────────────────────────────────────────────────
  const setProfile = useCallback(
    (update: UserProfile | ((prev: UserProfile) => UserProfile)) => {
      setProfileState((prev) => {
        const next = typeof update === "function" ? update(prev) : update;
        profileRef.current = next;

        // ALWAYS cache to localStorage synchronously. For anonymous users this
        // is the primary store (and the migration source on signup); for authed
        // users it's an offline cache + safety net. Avatar data URL is cached
        // under a separate key because it's large and never sent to the DB.
        try {
          if (next.avatarUrl?.startsWith("data:")) {
            localStorage.setItem(STORAGE_KEY + ":avatar", next.avatarUrl);
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          const uid = authedUserRef.current?.id;
          if (uid) markProfileCacheOwner(localStorage, uid);
        } catch (err) {
          setNotice(
            err instanceof DOMException && err.name === "QuotaExceededError"
              ? "Storage full — profile changes won't be saved. Try clearing browser data."
              : "Couldn't cache profile locally."
          );
        }

        // ALWAYS attempt a server save. The route is cookie-authed: it persists
        // to the DB for signed-in users (regardless of client session state)
        // and 401s for anonymous users (scheduleSave then relies on the LS
        // write above). No client-side auth gate — that was the save bug.
        scheduleSave(next);
        window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));

        return next;
      });
    },
    [scheduleSave]
  );

  // ─── resetProfile ────────────────────────────────────────────────────────
  const resetProfile = useCallback(() => {
    setProfileState(DEFAULT_PROFILE);
    profileRef.current = DEFAULT_PROFILE;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(STORAGE_KEY + ":local");
      localStorage.removeItem(STORAGE_KEY + ":avatar");
      window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
    } catch {}
  }, []);

  // ─── saveNow ─────────────────────────────────────────────────────────────
  const saveNow = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    // Save on /profile is where the "Complete profile" banner sends people, so
    // it is what marks onboarding complete.
    if (!profileRef.current.completedAt) {
      const completedAt = new Date().toISOString();
      profileRef.current = { ...profileRef.current, completedAt };
      setProfileState((prev) => ({ ...prev, completedAt: prev.completedAt ?? completedAt }));
    }
    (async () => {
      const profileToSave = { ...profileRef.current };
      // Always cache locally first so nothing is lost regardless of the result.
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(profileToSave));
        const uid = authedUserRef.current?.id;
        if (uid) markProfileCacheOwner(localStorage, uid);
      } catch {}

      // Avatar (data: URL) uploaded server-side via service role — see scheduleSave.
      const uid = authedUserRef.current?.id;
      const row = profileToRow(uid ?? "", profileToSave);
      if (!row.email && profileToSave.email) row.email = profileToSave.email;
      const body: Record<string, unknown> = { ...row };
      if (profileToSave.avatarUrl?.startsWith("data:")) body.avatar_data_url = profileToSave.avatarUrl;
      try {
        const res = await fetch("/api/profile/save", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.status === 401) {
          // Anonymous — LS copy above is the store. Show saved (locally).
          setSavedAt(Date.now());
          setNotice("Saved on this device. Sign in to sync it to your account.");
          return;
        }
        if (res.ok) {
          const saved = (await res.json().catch(() => ({}))).profile as ProfileRow | undefined;
          const newAvatar = saved?.avatar_url;
          if (newAvatar && !newAvatar.startsWith("data:") && newAvatar !== profileToSave.avatarUrl) {
            setProfileState((prev) => ({ ...prev, avatarUrl: newAvatar }));
            profileRef.current = { ...profileRef.current, avatarUrl: newAvatar };
            try { localStorage.removeItem(STORAGE_KEY + ":avatar"); } catch {}
          }
          // Explicit Save click → prominent confirmation toast. (Auto-save on
          // edit stays quiet; it only updates savedAt for the subtle pill.)
          setSavedAt(Date.now());
          setNotice("Profile saved to your account.");
          return;
        }
        const errBody = await res.json().catch(() => ({}));
        console.error("[profile saveNow] /api/profile/save failed:", res.status, errBody);
        setNotice(`Save failed: ${errBody.error ?? `HTTP ${res.status}`}. Try again.`);
      } catch (err) {
        console.error("[profile saveNow] network error:", err);
        setNotice("Save failed: network error. Check your connection.");
      }
    })();
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);

  return { profile, setProfile, resetProfile, saveNow, mounted, savedAt, notice, clearNotice, user };
}

// ─── Shared context ───────────────────────────────────────────────────────
type ProfileContextValue = ReturnType<typeof useProfileController>;

const ProfileContext = createContext<ProfileContextValue | null>(null);

// Single instance of the controller for the whole app. Wrap the app body in
// this (see src/app/layout.tsx). Written with createElement so this file can
// stay a .ts module (no JSX).
/**
 * SIGNED_IN needs a profile load only when no load has started for this user
 * on the current mount (a different account, or none yet).
 */
export function shouldLoadProfileOnSignedIn(
  userId: string,
  loadStartedForUserId: string | null,
): boolean {
  return loadStartedForUserId !== userId;
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const value = useProfileController();
  return createElement(ProfileContext.Provider, { value }, children);
}

// Benign no-op fallback for the theoretical case of rendering outside the
// provider. The provider wraps the entire app (src/app/layout.tsx), so every
// real consumer gets the shared instance; this just prevents a crash and
// avoids a conditional hook call.
const FALLBACK_CONTEXT: ProfileContextValue = {
  profile: DEFAULT_PROFILE,
  setProfile: () => {},
  resetProfile: () => {},
  saveNow: () => {},
  mounted: false,
  savedAt: null,
  notice: null,
  clearNotice: () => {},
  user: null,
};

// Public hook — reads the single shared instance from context.
export function useProfile(): ProfileContextValue {
  return useContext(ProfileContext) ?? FALLBACK_CONTEXT;
}
