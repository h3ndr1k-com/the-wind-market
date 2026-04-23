"use client";

import { useState, useEffect, useCallback } from "react";
import { UserProfile } from "@/types";

const STORAGE_KEY = "kite_user_profile";

export const DEFAULT_PROFILE: UserProfile = {
  name: "",
  skillLevel: "intermediate",
  bio: "",
  homeBase: "",
  homeAirport: "",
  email: "",
  phone: "",
  notifications: {
    channels: ["email"],
    watchSpotIds: [],
    watchAirport: "",
    windThresholdKts: 18,
    maxFlightPriceUsd: null,
  },
  favoriteSpots: [],
  gear: [],
};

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
      favoriteSpots: parsed.favoriteSpots ?? [],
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

  return { profile, setProfile, resetProfile, mounted, savedAt };
}
