"use client";

import { useState, useCallback } from "react";
import { UserLocation } from "@/types";

const STORAGE_KEY = "kite-user-location";

function getCached(): UserLocation | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch {}
  return null;
}

export function useGeolocation() {
  const [location, setLocation] = useState<UserLocation | null>(getCached);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser");
      return;
    }

    setLoading(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const loc: UserLocation = {
          lat: position.coords.latitude,
          lon: position.coords.longitude,
        };
        setLocation(loc);
        setLoading(false);
        try {
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify(loc));
        } catch {}
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  }, []);

  return { location, error, loading, requestLocation };
}
