"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";

const STORAGE_KEY = "kite_origin_airport";
const LEGACY_CLEARED_KEY = "kite_origin_airport_cleared";
const PARAM_KEY = "origin";
const IATA_RE = /^[A-Z]{2,3}$/;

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
      setOriginState(readLocalStorage());
    }

    setMounted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setOrigin = useCallback(
    (iata: string) => {
      const upper = iata.toUpperCase();
      setOriginState(upper);

      try {
        if (upper) {
          localStorage.setItem(STORAGE_KEY, upper);
        } else {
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
    } catch {}
    // Re-read so that the profile.homeAirport fallback re-hydrates the field
    // immediately. "Clear" means "reset to profile default", not "empty".
    setOriginState(readLocalStorage());

    const params = new URLSearchParams(searchParams.toString());
    params.delete(PARAM_KEY);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }, [searchParams, router, pathname]);

  return { origin: mounted ? origin : "", setOrigin, clearOrigin };
}
