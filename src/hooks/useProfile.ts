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

export function useProfile() {
  const [profile, setProfileState] = useState<UserProfile>(DEFAULT_PROFILE);
  const [mounted, setMounted] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const profileRef = useRef<UserProfile>(DEFAULT_PROFILE);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authedUserRef = useRef<User | null>(null);

  // ─── Supabase write (debounced) ──────────────────────────────────────────
  // CRITICAL: check the error on every upsert. RLS denials, expired sessions,
  // and network failures all return `{ error }` instead of throwing — silent
  // failures were the reason profiles weren't saving for the past few days.
  const scheduleSave = useCallback((p: UserProfile, userId: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      const supabase = createBrowserSupabaseClient();
      const row = profileToRow(userId, p);
      if (!row.email && p.email) row.email = p.email;
      const { error } = await supabase
        .from("profiles")
        .upsert(row, { onConflict: "user_id" });
      if (error) {
        console.error("[profile save] upsert failed:", error.message, error);
        setNotice(`Save failed: ${error.message}. Try signing in again.`);
        return;
      }
      setSavedAt(Date.now());
    }, DEBOUNCE_MS);
  }, []);

  // ─── Load profile from Supabase + merge LS local-only fields ────────────
  const loadAuthedProfile = useCallback(
    async (user: User) => {
      const supabase = createBrowserSupabaseClient();
      const ls = readLocalProfile();

      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle();

      if (error) {
        // Fall back to LS on Supabase error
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

        const { data: saved } = await supabase
          .from("profiles")
          .upsert(row, { onConflict: "user_id" })
          .select()
          .single();

        const loaded = saved
          ? mergeLocalInto(rowToProfile(saved as ProfileRow), ls)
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
          scheduleSave(loaded, user.id);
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

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      const user = session?.user ?? null;
      authedUserRef.current = user;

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

      if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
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

        const user = authedUserRef.current;
        if (user) {
          // Authed: all fields go to Supabase. If the avatar is a data: URL,
          // also keep it in localStorage so it survives on this device.
          if (next.avatarUrl?.startsWith("data:")) {
            try { localStorage.setItem(STORAGE_KEY + ":avatar", next.avatarUrl); } catch {}
          }
          scheduleSave(next, user.id);
          window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
        } else {
          // Anonymous: full profile to LS
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
            setSavedAt(Date.now());
            window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
          } catch (err) {
            // Storage quota exceeded (common in Safari private mode)
            setNotice(
              err instanceof DOMException && err.name === "QuotaExceededError"
                ? "Storage full — profile changes won't be saved. Try clearing browser data."
                : "Couldn't save profile locally. Changes may be lost."
            );
          }
        }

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
    const user = authedUserRef.current;
    if (user) {
      // Flush debounce immediately
      if (debounceRef.current) clearTimeout(debounceRef.current);
      const supabase = createBrowserSupabaseClient();
      const row = profileToRow(user.id, profileRef.current);
      if (!row.email && profileRef.current.email) row.email = profileRef.current.email;
      supabase
        .from("profiles")
        .upsert(row, { onConflict: "user_id" })
        .then(({ error }) => {
          if (error) {
            console.error("[profile saveNow] upsert failed:", error.message, error);
            setNotice(`Save failed: ${error.message}. Try signing in again.`);
            return;
          }
          setSavedAt(Date.now());
        });
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(profileRef.current));
      } catch {}
      setSavedAt(Date.now());
    }
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);

  return { profile, setProfile, resetProfile, saveNow, mounted, savedAt, notice, clearNotice };
}
