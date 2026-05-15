"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { FavoriteSpot, UserProfile } from "@/types";
import { KITE_LOCATIONS, KITE_SPOTS } from "@/lib/spots-data";

const STORAGE_KEY = "kite_user_profile";
// Same-tab broadcast channel for profile changes. The browser's `storage`
// event only fires on OTHER tabs, so sibling components on the same page
// (e.g. ProfileIdentity writing while ProfilePreferences' useCurrency reads)
// need an in-page bus to stay in sync. Without this, each useProfile() call
// has its own useState and goes stale until the next mount.
const PROFILE_CHANGE_EVENT = "kite:profile-changed";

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
    // TODO(user): default threshold for the wind-value alert.
    // Wind value is a 1.0–5.0 score (60% wind quality + 40% flight value).
    // Pick a default that's "noteworthy but not spammy" — see scoring.ts:627.
    minWindValueStars: 4.0,
  },
  favoriteSpots: [],
  gear: [],
  preferences: {
    // null currency means "auto-derive from origin airport country" — see
    // useCurrency. Users opt in to a fixed currency by picking one in the
    // Profile > Preferences section.
    currency: null,
    // knots is the kiter native unit; the picker lets users switch to mph or km/h.
    windSpeedUnit: "knots",
  },
};

// Back-compat: favoriteSpots used to be [{ spotId, rating, note, visitedAt }].
// New shape carries city + country directly so users can save free-form cities.
// When we see an old entry, derive city/country from the curated spot/location
// tables so existing profiles don't break.
function migrateFavorite(raw: Partial<FavoriteSpot> & { spotId?: string }): FavoriteSpot {
  // Country is optional — free-typed cities (Podersdorf-style) save with
  // city only. Requiring both would silently blank the entry on reload.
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

// A real 256x256 JPEG @ 0.85 quality is ~3-15kb in base64. Anything
// significantly shorter is a test artefact / placeholder pixel that
// shouldn't be shown as the user's profile photo. Self-heals stale
// dev-mode pollution in localStorage so users never see a stuck red
// dot on the profile page.
const MIN_AVATAR_BYTES = 500;

function isUsableAvatar(url: string | undefined): boolean {
  if (!url) return false;
  if (!url.startsWith("data:image/")) return true; // remote URLs trusted
  return url.length >= MIN_AVATAR_BYTES;
}

// v4 Supabase migration plan (read this before wiring accounts):
//   1. On first authenticated login, read this localStorage profile.
//   2. UPSERT into a `profiles` table keyed by Supabase user_id, with these
//      columns: home_airport, email (now verified via magic link), sport,
//      skill_level, weight_kg, currency, wind_speed_unit, notification_prefs
//      (JSONB), favorite_spots (JSONB or join table), gear (JSONB or join),
//      completed_at, created_at, updated_at.
//   3. After successful upsert, `localStorage.removeItem(STORAGE_KEY)` so
//      subsequent loads come from Supabase. Keep the LS read as a fallback
//      for ~30 days post-launch in case anyone's offline.
//   4. Enable RLS on day one: users can only SELECT/UPDATE their own row.
//   5. The `favoriteSpots` shape has already been migrated once (city+country
//      added in 2026-04). Keep migrateFavorite() for any users still on the
//      old shape when they upgrade to accounts.
function readProfile(): UserProfile {
  if (typeof window === "undefined") return DEFAULT_PROFILE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    // Auto-migrate pre-completedAt profiles: anyone who already has both
    // homeAirport + email set has effectively finished onboarding, so
    // backfill a timestamp so they don't get nagged by the banner.
    const inferredCompletedAt =
      parsed.completedAt ??
      (parsed.homeAirport && parsed.email ? new Date().toISOString() : null);
    return {
      ...DEFAULT_PROFILE,
      ...parsed,
      completedAt: inferredCompletedAt,
      avatarUrl: isUsableAvatar(parsed.avatarUrl) ? parsed.avatarUrl! : "",
      notifications: {
        ...DEFAULT_PROFILE.notifications,
        ...(parsed.notifications ?? {}),
      },
      favoriteSpots: (parsed.favoriteSpots ?? []).map(migrateFavorite),
      gear: parsed.gear ?? [],
      preferences: {
        ...DEFAULT_PROFILE.preferences,
        ...(parsed.preferences ?? {}),
      },
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function useProfile() {
  const [profile, setProfileState] = useState<UserProfile>(DEFAULT_PROFILE);
  const [mounted, setMounted] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  // Mirror the latest profile into a ref so saveNow can read it without
  // having to call the state setter (which would bail out on a same-ref
  // return and silently drop the side-effect).
  const profileRef = useRef<UserProfile>(DEFAULT_PROFILE);

  useEffect(() => {
    const initial = readProfile();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR hydration: localStorage isn't available during render, so the canonical Next.js pattern is to mirror it into state on mount.
    setProfileState(initial);
    profileRef.current = initial;
    setMounted(true);

    // Stay in sync with other useProfile() instances on the same page (custom
    // event) and with other tabs (storage event). Without this, useCurrency's
    // internal useProfile() reads a stale snapshot when its sibling component
    // edits homeBase.
    const refresh = () => {
      const next = readProfile();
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
  }, []);

  const setProfile = useCallback(
    (update: UserProfile | ((prev: UserProfile) => UserProfile)) => {
      setProfileState((prev) => {
        const next = typeof update === "function" ? update(prev) : update;
        profileRef.current = next;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          // Saved indicator: a timestamp consumers can watch to flash a "✓
          // Saved" pill. Avoids the "does this actually save?" question.
          setSavedAt(Date.now());
          // Broadcast so sibling useProfile() instances on the same page
          // pick up the change immediately (useCurrency, flight hooks, etc.).
          window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
        } catch {}
        return next;
      });
    },
    []
  );

  const resetProfile = useCallback(() => {
    setProfileState(DEFAULT_PROFILE);
    profileRef.current = DEFAULT_PROFILE;
    try {
      localStorage.removeItem(STORAGE_KEY);
      window.dispatchEvent(new Event(PROFILE_CHANGE_EVENT));
    } catch {}
  }, []);

  // Explicit "Save" action. Auto-save already persists on every setProfile,
  // so this is purely affordance: re-write current state to localStorage
  // and bump savedAt so the "Saved" pill flashes — giving the user clear
  // confirmation when they click the button.
  //
  // Don't route through setProfileState here: returning the same reference
  // makes React bail on the update, which can drop side-effects fired
  // inside the updater. Read from the ref instead.
  const saveNow = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profileRef.current));
    } catch {}
    setSavedAt(Date.now());
  }, []);

  return { profile, setProfile, resetProfile, saveNow, mounted, savedAt };
}
