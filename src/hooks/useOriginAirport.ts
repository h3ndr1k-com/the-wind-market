"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { useGeolocation } from "./useGeolocation";
import { findNearestAirport, haversineDistance } from "@/lib/utils";

const STORAGE_KEY = "kite_origin_airport";
const LEGACY_CLEARED_KEY = "kite_origin_airport_cleared";
const GEO_ATTEMPTED_KEY = "kite_geo_origin_attempted";
const USER_CLEARED_KEY = "kite_origin_user_cleared";
const PARAM_KEY = "origin";
const IATA_RE = /^[A-Z]{2,3}$/;
// Don't auto-pick an airport that's absurdly far from the user — the hub list
// is sparse, so a user in a gap could otherwise be assigned a hub 1000s of km
// away. Beyond this, leave origin empty so they choose manually.
const GEO_MAX_KM = 1500;

// Session-scoped "the user explicitly emptied the field" flag. Blocks the
// geolocation auto-pick from snapping a "nearest hub" back into an
// intentionally empty input — including on fresh mounts after navigation,
// where a per-instance ref would reset and useGeolocation's sessionStorage
// cache would hand the effect a location immediately. Cleared when the user
// commits a real airport; expires with the session so geo defaults return
// on the next visit.
function userClearedThisSession(): boolean {
  try {
    return sessionStorage.getItem(USER_CLEARED_KEY) === "1";
  } catch {
    return false;
  }
}

function readLocalStorage(): string {
  if (typeof window === "undefined") return "";
  try {
    // Migrate any user who hit the old "Clear" path: that wrote a sentinel
    // that permanently suppressed the profile fallback. Profile is the
    // durable default; the override layer is per-session only.
    localStorage.removeItem(LEGACY_CLEARED_KEY);
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && IATA_RE.test(stored.toUpperCase())) return stored.toUpperCase();
    const profileRaw = localStorage.getItem("kite_user_profile");
    if (profileRaw) {
      const profile = JSON.parse(profileRaw);
      const home = (profile?.homeAirport || "").toUpperCase();
      if (home && IATA_RE.test(home)) return home;
    }
  } catch {}
  return "";
}

export function useOriginAirport(): {
  origin: string;
  setOrigin: (iata: string) => void;
  clearOrigin: () => void;
} {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { location, requestLocation } = useGeolocation();
  const [mounted, setMounted] = useState(false);
  const [origin, setOriginState] = useState("");

  // Run once on mount: seed state from URL or localStorage. After mount the
  // input is the source of truth — re-running on every searchParams change
  // would resurrect old values mid-keystroke (the user backspaces to "D",
  // the URL param fails the IATA regex, the effect falls back to profile,
  // input snaps back to the original airport).
  useEffect(() => {
    const urlParam = searchParams.get(PARAM_KEY)?.toUpperCase() ?? "";

    if (urlParam && IATA_RE.test(urlParam)) {
      setOriginState(urlParam);
      try {
        localStorage.setItem(STORAGE_KEY, urlParam);
      } catch {}
    } else {
      const stored = readLocalStorage();
      setOriginState(stored);
      // No airport anywhere → try geolocation as the fallback. Once per session
      // (the flag survives a denial so we don't re-prompt on every navigation).
      if (!stored) {
        let attempted = false;
        try {
          attempted = sessionStorage.getItem(GEO_ATTEMPTED_KEY) === "1";
          if (!attempted) sessionStorage.setItem(GEO_ATTEMPTED_KEY, "1");
        } catch {}
        if (!attempted) requestLocation();
      }
    }

    setMounted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Geolocation resolved and we still have no origin → derive the nearest hub
  // and adopt it (persisted so it sticks across pages and survives reloads).
  // Guarded by GEO_MAX_KM so a user in a coverage gap isn't handed a far hub.
  useEffect(() => {
    if (!mounted || origin || !location || userClearedThisSession()) return;
    const airport = findNearestAirport(location.lat, location.lon);
    const dist = haversineDistance(location.lat, location.lon, airport.lat, airport.lon);
    if (dist <= GEO_MAX_KM && IATA_RE.test(airport.code)) {
      setOriginState(airport.code);
      try {
        localStorage.setItem(STORAGE_KEY, airport.code);
      } catch {}
    }
  }, [mounted, origin, location]);

  const setOrigin = useCallback(
    (iata: string) => {
      const upper = iata.toUpperCase();
      setOriginState(upper);

      try {
        // Committing a real airport re-enables geo defaults; clearing to empty
        // (the autocomplete's X on the home bar routes here) marks it
        // user-cleared so the geo effect won't refill it, on this page or after
        // navigation.
        if (upper) {
          sessionStorage.removeItem(USER_CLEARED_KEY);
          localStorage.setItem(STORAGE_KEY, upper);
        } else {
          sessionStorage.setItem(USER_CLEARED_KEY, "1");
          // Empty input → reset to profile default. The hook re-reads profile
          // on next mount; here we just drop the override so the fallback wins.
          localStorage.removeItem(STORAGE_KEY);
        }
      } catch {}

      // Update URL search params preserving existing ones
      const params = new URLSearchParams(searchParams.toString());
      if (upper) {
        params.set(PARAM_KEY, upper);
      } else {
        params.delete(PARAM_KEY);
      }
      router.push(`${pathname}?${params.toString()}`);
    },
    [searchParams, router, pathname]
  );

  const clearOrigin = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      // Suppress both refill paths for the rest of the session: the geo
      // effect (USER_CLEARED_KEY) and a fresh geolocation prompt
      // (GEO_ATTEMPTED_KEY). A per-instance ref wouldn't survive navigation.
      sessionStorage.setItem(USER_CLEARED_KEY, "1");
      sessionStorage.setItem(GEO_ATTEMPTED_KEY, "1");
    } catch {}
    // "Clear" empties the field so the user can type a new airport. It must NOT
    // re-hydrate the profile/nearest default — that read as "the X did nothing".
    setOriginState("");

    const params = new URLSearchParams(searchParams.toString());
    params.delete(PARAM_KEY);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }, [searchParams, router, pathname]);

  return { origin: mounted ? origin : "", setOrigin, clearOrigin };
}
