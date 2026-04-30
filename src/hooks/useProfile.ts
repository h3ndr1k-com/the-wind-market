"use client";

import { useState, useEffect, useCallback } from "react";
import { FavoriteSpot, UserProfile } from "@/types";
import { KITE_LOCATIONS, KITE_SPOTS } from "@/lib/spots-data";

const STORAGE_KEY = "kite_user_profile";

export const DEFAULT_PROFILE: UserProfile = {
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

function readProfile(): UserProfile {
  if (typeof window === "undefined") return DEFAULT_PROFILE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    return {
      ...DEFAULT_PROFILE,
      ...parsed,
      notifications: {
        ...DEFAULT_PROFILE.notifications,
        ...(parsed.notifications ?? {}),
      },
      favoriteSpots: (parsed.favoriteSpots ?? []).map(migrateFavorite),
      gear: parsed.gear ?? [],
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function useProfile() {
  const [profile, setProfileState] = useState<UserProfile>(DEFAULT_PROFILE);
  const [mounted, setMounted] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR hydration: localStorage isn't available during render, so the canonical Next.js pattern is to mirror it into state on mount.
    setProfileState(readProfile());
    setMounted(true);
  }, []);

  const setProfile = useCallback(
    (update: UserProfile | ((prev: UserProfile) => UserProfile)) => {
      setProfileState((prev) => {
        const next = typeof update === "function" ? update(prev) : update;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          // Saved indicator: a timestamp consumers can watch to flash a "✓
          // Saved" pill. Avoids the "does this actually save?" question.
          setSavedAt(Date.now());
        } catch {}
        return next;
      });
    },
    []
  );

  const resetProfile = useCallback(() => {
    setProfileState(DEFAULT_PROFILE);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }, []);

  // Explicit "Save" action. Auto-save already runs on every setProfile, so
  // this is mostly affordance: re-writes the current profile and flashes the
  // saved indicator so the user gets a clear "Saved" confirmation.
  const saveNow = useCallback(() => {
    setProfileState((current) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
        setSavedAt(Date.now());
      } catch {}
      return current;
    });
  }, []);

  return { profile, setProfile, resetProfile, saveNow, mounted, savedAt };
}
