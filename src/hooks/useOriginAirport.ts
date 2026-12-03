"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { useGeolocation } from "./useGeolocation";
import {
  findGeolocationAirportByCode,
  findNearestAirport,
  haversineDistance,
} from "@/lib/utils";

const STORAGE_KEY = "kite_origin_airport";
const LEGACY_CLEARED_KEY = "kite_origin_airport_cleared";
const GEO_ATTEMPTED_KEY = "kite_geo_origin_attempted";
const USER_CLEARED_KEY = "kite_origin_user_cleared";
const ORIGIN_SOURCE_KEY = "kite_origin_airport_source";
const PARAM_KEY = "origin";
const IATA_RE = /^[A-Z]{2,3}$/;
// Don't auto-pick an airport that's absurdly far from the user — the hub list
// is sparse, so a user in a gap could otherwise be assigned a hub 1000s of km
// away. Beyond this, leave origin empty so they choose manually.
const GEO_MAX_KM = 1500;
type OriginSource = "geo" | "manual" | "profile" | "legacy" | null;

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

function readLocalStorage(): { origin: string; source: OriginSource } {
  if (typeof window === "undefined") return { origin: "", source: null };
  try {
    // Migrate any user who hit the old "Clear" path: that wrote a sentinel
    // that permanently suppressed the profile fallback. Profile is the
    // durable default; the override layer is per-session only.
    localStorage.removeItem(LEGACY_CLEARED_KEY);
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && IATA_RE.test(stored.toUpperCase())) {
      const source = localStorage.getItem(ORIGIN_SOURCE_KEY);
      return {
        origin: stored.toUpperCase(),
        source: source === "geo" || source === "manual" ? source : "legacy",
      };
    }
    const profileRaw = localStorage.getItem("kite_user_profile");
    if (profileRaw) {
      const profile = JSON.parse(profileRaw);
      const home = (profile?.homeAirport || "").toUpperCase();
      if (home && IATA_RE.test(home)) return { origin: home, source: "profile" };
    }
  } catch {}
  return { origin: "", source: null };
}

export function useOriginAirport(): {
  origin: string;
  setOrigin: (iata: string) => void;
  clearOrigin: () => void;
} {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { location } = useGeolocation();
  const [mounted, setMounted] = useState(false);
  const [origin, setOriginState] = useState("");
  const [originSource, setOriginSource] = useState<OriginSource>(null);

  // Run once on mount: seed state from URL or localStorage. After mount the
  // input is the source of truth — re-running on every searchParams change
  // would resurrect old values mid-keystroke (the user backspaces to "D",
  // the URL param fails the IATA regex, the effect falls back to profile,
  // input snaps back to the original airport).
  //
  // Accept both `?origin=` (legacy / useOriginAirport) and `?from=` (deals /
  // search-window). DealsClient prices off `from`; useCurrency reads this
  // hook — if we only honored `origin`, a shared `/deals?from=BER` link kept
  // a stale LHR/YUL in localStorage and showed the wrong currency.
  useEffect(() => {
    const urlParam = (
      searchParams.get(PARAM_KEY) ||
      searchParams.get("from") ||
      ""
    ).toUpperCase();

    if (urlParam && IATA_RE.test(urlParam)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync from external sources (URL param, geolocation) and persist to localStorage.
      setOriginState(urlParam);
      setOriginSource("manual");
      try {
        localStorage.setItem(STORAGE_KEY, urlParam);
        localStorage.setItem(ORIGIN_SOURCE_KEY, "manual");
      } catch {}
    } else {
      const stored = readLocalStorage();
      setOriginState(stored.origin);
      setOriginSource(stored.source);
      // Geolocation is requested on origin-field focus (SearchWindow), not on
      // page load — avoids permission prompts during LCP and satisfies LH
      // "geolocation on page load".
    }

    setMounted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Geolocation resolved → derive the nearest hub and adopt it when there is no
  // explicit origin, or refresh an origin that was itself selected by geo.
  // Manual/profile choices always win. A one-time legacy correction handles
  // airports saved before source tracking existed: only replace them when the
  // old airport is clearly wrong (>250 km away) and the new one is local
  // (<100 km). This repairs Montreal users previously persisted as YYZ without
  // casually overriding a nearby airport they intentionally selected.
  useEffect(() => {
    if (!mounted || !location || userClearedThisSession()) return;
    const airport = findNearestAirport(location.lat, location.lon);
    const dist = haversineDistance(location.lat, location.lon, airport.lat, airport.lon);
    const legacyAirport = originSource === "legacy"
      ? findGeolocationAirportByCode(origin)
      : undefined;
    const legacyDist = legacyAirport
      ? haversineDistance(location.lat, location.lon, legacyAirport.lat, legacyAirport.lon)
      : 0;
    const shouldRepairLegacy =
      originSource === "legacy" &&
      airport.code !== origin &&
      dist <= 100 &&
      legacyDist >= 250;
    const shouldAdopt = !origin || originSource === "geo" || shouldRepairLegacy;
    if (shouldAdopt && dist <= GEO_MAX_KM && IATA_RE.test(airport.code)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync from external sources (URL param, geolocation) and persist to localStorage.
      setOriginState(airport.code);
      setOriginSource("geo");
      try {
        localStorage.setItem(STORAGE_KEY, airport.code);
        localStorage.setItem(ORIGIN_SOURCE_KEY, "geo");
      } catch {}
    }
  }, [mounted, origin, originSource, location]);

  const setOrigin = useCallback(
    (iata: string) => {
      const upper = iata.toUpperCase();
      setOriginState(upper);
      setOriginSource(upper ? "manual" : null);

      try {
        // Committing a real airport re-enables geo defaults; clearing to empty
        // (the autocomplete's X on the home bar routes here) marks it
        // user-cleared so the geo effect won't refill it, on this page or after
        // navigation.
        if (upper) {
          sessionStorage.removeItem(USER_CLEARED_KEY);
          localStorage.setItem(STORAGE_KEY, upper);
          localStorage.setItem(ORIGIN_SOURCE_KEY, "manual");
        } else {
          sessionStorage.setItem(USER_CLEARED_KEY, "1");
          // Empty input → reset to profile default. The hook re-reads profile
          // on next mount; here we just drop the override so the fallback wins.
          localStorage.removeItem(STORAGE_KEY);
          localStorage.removeItem(ORIGIN_SOURCE_KEY);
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
      localStorage.removeItem(ORIGIN_SOURCE_KEY);
      // Suppress both refill paths for the rest of the session: the geo
      // effect (USER_CLEARED_KEY) and a fresh geolocation prompt
      // (GEO_ATTEMPTED_KEY). A per-instance ref wouldn't survive navigation.
      sessionStorage.setItem(USER_CLEARED_KEY, "1");
      sessionStorage.setItem(GEO_ATTEMPTED_KEY, "1");
    } catch {}
    // "Clear" empties the field so the user can type a new airport. It must NOT
    // re-hydrate the profile/nearest default — that read as "the X did nothing".
    setOriginState("");
    setOriginSource(null);

    const params = new URLSearchParams(searchParams.toString());
    params.delete(PARAM_KEY);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }, [searchParams, router, pathname]);

  return { origin: mounted ? origin : "", setOrigin, clearOrigin };
}
