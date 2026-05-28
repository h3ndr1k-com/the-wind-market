"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { User } from "@supabase/supabase-js";
import { FavoriteSpot, UserProfile } from "@/types";
import { KITE_LOCATIONS, KITE_SPOTS } from "@/lib/spots-data";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { ProfileRow, rowToProfile, profileToRow } from "@/lib/profile-schema";

const STORAGE_KEY = "kite_user_profile";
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

// Uploads a data: URL avatar to Supabase Storage and returns the public https://
// URL. Falls back to the original dataUrl on any error so the UI is never broken.
// Path = avatars/{userId}/avatar.{ext} — RLS enforces owner-only writes.
async function uploadAvatarToStorage(userId: string, dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith("data:image/")) return dataUrl;
  try {
    const [header, b64] = dataUrl.split(",");
    const mime = header.match(/data:(.*?);/)?.[1] ?? "image/jpeg";
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: mime });
    // Normalise ext: "image/jpeg"→"jpg", "image/png"→"png", strip any +suffix
    const raw = mime.split("/")[1]?.replace(/[+;].*/, "") ?? "jpg";
    const ext = raw === "jpeg" ? "jpg" : raw;
    const path = `${userId}/avatar.${ext}`;
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.storage
      .from("avatars")
      .upload(path, blob, { upsert: true, contentType: mime });
    if (error) {
      console.error("[avatar upload] failed:", error.message);
      return dataUrl;
    }
    const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(path);
    // Append upload timestamp so re-uploads bust the CDN cache.
    return `${publicUrl}?t=${Date.now()}`;
  } catch (err) {
    console.error("[avatar upload] exception:", err);
    return dataUrl;
  }
}

export function useProfile() {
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
      const profileToSave = { ...p };
      const uid = authedUserRef.current?.id;
      if (uid && p.avatarUrl?.startsWith("data:")) {
        const httpsUrl = await uploadAvatarToStorage(uid, p.avatarUrl);
        if (!httpsUrl.startsWith("data:")) {
          profileToSave.avatarUrl = httpsUrl;
          setProfileState((prev) => ({ ...prev, avatarUrl: httpsUrl }));
          profileRef.current = { ...profileRef.current, avatarUrl: httpsUrl };
          try { localStorage.removeItem(STORAGE_KEY + ":avatar"); } catch {}
        }
      }

      // Server overwrites user_id + email from the authenticated cookie, so
      // the value we pass here is irrelevant for authed users; "" is fine.
      const row = profileToRow(uid ?? "", profileToSave);
      if (!row.email && p.email) row.email = p.email;
      try {
        const res = await fetch("/api/profile/save", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(row),
        });
        if (res.status === 401) {
          // Not signed in server-side — anonymous user. Persist locally; this
          // LS copy migrates to the DB on the next authenticated load.
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); } catch {}
          setSavedAt(Date.now());
          return;
        }
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          console.error("[profile save] /api/profile/save failed:", res.status, errBody);
          setNotice(`Save failed: ${errBody.error ?? `HTTP ${res.status}`}. Try again.`);
          return;
        }
        setSavedAt(Date.now());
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
      const ls = readLocalProfile();

      // Server route validates auth via cookies and reads via service role —
      // bypasses every browser-client-session-state failure mode.
      let data: ProfileRow | null = null;
      try {
        const res = await fetch("/api/profile/load", { credentials: "include" });
        if (!res.ok) {
          console.error("[profile load] /api/profile/load failed:", res.status);
          setProfileState(ls);
          profileRef.current = ls;
          setMounted(true);
          return;
        }
        const json = await res.json();
        data = (json.profile as ProfileRow | null) ?? null;
      } catch (err) {
        console.error("[profile load] network error:", err);
        setProfileState(ls);
        profileRef.current = ls;
        setMounted(true);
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
          });
          if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            console.error("[profile load] initial save failed:", res.status, errBody);
            setNotice(`Couldn't save profile: ${errBody.error ?? `HTTP ${res.status}`}. Try signing out and back in.`);
            setProfileState(profileToMigrate);
            profileRef.current = profileToMigrate;
            setMounted(true);
            return;
          }
          const json = await res.json();
          saved = (json.profile as ProfileRow | null) ?? null;
        } catch (err) {
          console.error("[profile load] initial save network error:", err);
          setProfileState(profileToMigrate);
          profileRef.current = profileToMigrate;
          setMounted(true);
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
      }

      setMounted(true);
    },
    [scheduleSave] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // ─── Realtime cross-tab/device sync ─────────────────────────────────────
  const subscribeRealtime = useCallback(
    (userId: string) => {
      const supabase = createBrowserSupabaseClient();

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
    let cleanupRealtime: (() => void) | undefined;

    // Safety net — if onAuthStateChange or the Supabase profile fetch hangs,
    // unblock the UI after 3s with localStorage data so the page never gets
    // stuck on the loading skeleton.
    const mountedFallback = setTimeout(() => {
      setMounted((prev) => {
        if (prev) return prev;
        const ls = readLocalProfile();
        setProfileState(ls);
        profileRef.current = ls;
        return true;
      });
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
    async function resolveInitialUser(): Promise<User | null> {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          // CRITICAL: getSession() can return a valid session from storage
          // without the in-memory state being fully primed for subsequent
          // PostgREST calls. Explicitly re-apply setSession so the postgrest
          // client's accessToken getter sees the token. Without this, the
          // very next .from("profiles").upsert(...) goes out with no
          // Authorization header → auth.uid() is NULL → RLS WITH CHECK
          // silently rejects every write.
          if (session.access_token && session.refresh_token) {
            try {
              await supabase.auth.setSession({
                access_token: session.access_token,
                refresh_token: session.refresh_token,
              });
            } catch {}
          }
          console.log(`[useProfile] resolved via getSession: user=${session.user.id}`);
          return session.user;
        }
      } catch (err) {
        console.warn("[useProfile] getSession threw:", err);
      }
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        const json = await res.json();
        const serverUser = (json.user as User | null) ?? null;
        if (serverUser && json.access_token && json.refresh_token) {
          try {
            await supabase.auth.setSession({
              access_token: json.access_token,
              refresh_token: json.refresh_token,
            });
          } catch {}
        }
        console.log(`[useProfile] resolved via /api/auth/me: user=${serverUser?.id ?? "null"}`);
        return serverUser;
      } catch (err) {
        console.warn("[useProfile] /api/auth/me threw:", err);
        return null;
      }
    }

    (async () => {
      const user = await resolveInitialUser();
      if (!user) return; // SIGNED_OUT path handled by the onAuthStateChange listener below
      authedUserRef.current = user;
      setUser(user);  // <-- expose as state so consumers can gate render
      await loadAuthedProfile(user);
      cleanupRealtime = subscribeRealtime(user.id);
    })();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      // INITIAL_SESSION is owned by resolveInitialUser above (with server
      // fallback). Skipping here prevents a race where INITIAL_SESSION fires
      // with user=null in a privacy browser and wipes out a profile we just
      // loaded via /api/auth/me.
      if (event === "INITIAL_SESSION") return;

      const user = session?.user ?? null;
      authedUserRef.current = user;
      setUser(user);  // <-- keep state in sync with ref

      if (event === "SIGNED_OUT" || !user) {
        // Abort any pending Supabase write
        if (debounceRef.current) clearTimeout(debounceRef.current);
        cleanupRealtime?.();

        // Fall back to LS
        const ls = readLocalProfile();
        setProfileState(ls);
        profileRef.current = ls;
        setMounted(true);

        // Re-wire LS event listeners
        const refresh = () => {
          const next = readLocalProfile();
          profileRef.current = next;
          setProfileState(next);
        };
        const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY) refresh(); };
        window.addEventListener(PROFILE_CHANGE_EVENT, refresh);
        window.addEventListener("storage", onStorage);
        return () => {
          window.removeEventListener(PROFILE_CHANGE_EVENT, refresh);
          window.removeEventListener("storage", onStorage);
        };
      }

      // INITIAL_SESSION already returned early above; SIGNED_IN is the only
      // remaining authed-event we react to here (TOKEN_REFRESHED keeps the
      // same user and doesn't need a profile reload).
      if (event === "SIGNED_IN") {
        await loadAuthedProfile(user);
        cleanupRealtime = subscribeRealtime(user.id);
      }
    });

    return () => {
      clearTimeout(mountedFallback);
      subscription.unsubscribe();
      cleanupRealtime?.();
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [loadAuthedProfile, subscribeRealtime]);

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
    (async () => {
      const profileToSave = { ...profileRef.current };
      // Always cache locally first so nothing is lost regardless of the result.
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profileToSave)); } catch {}

      const uid = authedUserRef.current?.id;
      if (uid && profileRef.current.avatarUrl?.startsWith("data:")) {
        const httpsUrl = await uploadAvatarToStorage(uid, profileRef.current.avatarUrl);
        if (!httpsUrl.startsWith("data:")) {
          profileToSave.avatarUrl = httpsUrl;
          setProfileState((prev) => ({ ...prev, avatarUrl: httpsUrl }));
          profileRef.current = { ...profileRef.current, avatarUrl: httpsUrl };
          try { localStorage.removeItem(STORAGE_KEY + ":avatar"); } catch {}
        }
      }
      const row = profileToRow(uid ?? "", profileToSave);
      if (!row.email && profileToSave.email) row.email = profileToSave.email;
      try {
        const res = await fetch("/api/profile/save", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(row),
        });
        if (res.status === 401) {
          // Anonymous — LS copy above is the store. Show saved (locally).
          setSavedAt(Date.now());
          setNotice("Saved on this device. Sign in to sync it to your account.");
          return;
        }
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          console.error("[profile saveNow] /api/profile/save failed:", res.status, errBody);
          setNotice(`Save failed: ${errBody.error ?? `HTTP ${res.status}`}. Try again.`);
          return;
        }
        // Explicit Save click → prominent confirmation toast. (Auto-save on
        // edit stays quiet; it only updates savedAt for the subtle pill.)
        setSavedAt(Date.now());
        setNotice("Profile saved to your account.");
      } catch (err) {
        console.error("[profile saveNow] network error:", err);
        setNotice("Save failed: network error. Check your connection.");
      }
    })();
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);

  return { profile, setProfile, resetProfile, saveNow, mounted, savedAt, notice, clearNotice, user };
}
