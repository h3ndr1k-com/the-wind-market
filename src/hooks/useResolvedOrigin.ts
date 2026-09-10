"use client";

import { useMemo } from "react";

const STORAGE_KEY = "kite_origin_airport";
const IATA_RE = /^[A-Z]{2,3}$/;

function readStoredOrigin(): string {
  if (typeof window === "undefined") return "";
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && IATA_RE.test(stored.toUpperCase())) {
      return stored.toUpperCase();
    }
    const profileRaw = localStorage.getItem("kite_user_profile");
    if (profileRaw) {
      const profile = JSON.parse(profileRaw) as { homeAirport?: string };
      const home = (profile.homeAirport || "").toUpperCase();
      if (home && IATA_RE.test(home)) return home;
    }
  } catch {
    // ignore
  }
  return "";
}

/** Origin from the hook prop, then localStorage / profile — for Skyscanner CTAs. */
export function useResolvedOrigin(propOrigin: string): string {
  return useMemo(() => {
    if (propOrigin) return propOrigin.toUpperCase();
    return readStoredOrigin();
  }, [propOrigin]);
}
