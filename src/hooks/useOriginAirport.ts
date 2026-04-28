"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";

const STORAGE_KEY = "kite_origin_airport";
const CLEARED_KEY = "kite_origin_airport_cleared";
const PARAM_KEY = "origin";
const IATA_RE = /^[A-Z]{2,3}$/;

function readLocalStorage(): string {
  if (typeof window === "undefined") return "";
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && IATA_RE.test(stored.toUpperCase())) return stored.toUpperCase();
    // If the user explicitly cleared the origin, respect that — don't keep
    // resurrecting it from profile.homeAirport on every reload.
    if (localStorage.getItem(CLEARED_KEY) === "1") return "";
    // First-visit fallback: use profile.homeAirport so a brand-new user with
    // a set home airport doesn't have to re-type it on the home page.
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
          localStorage.removeItem(CLEARED_KEY);
        } else {
          localStorage.removeItem(STORAGE_KEY);
          localStorage.setItem(CLEARED_KEY, "1");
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
    setOriginState("");
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.setItem(CLEARED_KEY, "1");
    } catch {}

    const params = new URLSearchParams(searchParams.toString());
    params.delete(PARAM_KEY);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }, [searchParams, router, pathname]);

  return { origin: mounted ? origin : "", setOrigin, clearOrigin };
}
