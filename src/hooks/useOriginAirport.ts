"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";

const STORAGE_KEY = "kite_origin_airport";
const PARAM_KEY = "origin";
const IATA_RE = /^[A-Z]{2,3}$/;

function readLocalStorage(): string {
  if (typeof window === "undefined") return "";
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && IATA_RE.test(stored.toUpperCase())) return stored.toUpperCase();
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

  // SSR safety: read URL param + localStorage only after mount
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
  }, [searchParams]);

  const setOrigin = useCallback(
    (iata: string) => {
      const upper = iata.toUpperCase();
      setOriginState(upper);

      try {
        localStorage.setItem(STORAGE_KEY, upper);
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
    } catch {}

    const params = new URLSearchParams(searchParams.toString());
    params.delete(PARAM_KEY);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }, [searchParams, router, pathname]);

  return { origin: mounted ? origin : "", setOrigin, clearOrigin };
}
