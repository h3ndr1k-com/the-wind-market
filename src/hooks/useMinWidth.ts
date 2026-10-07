"use client";

import { useEffect, useState } from "react";

/**
 * Subscribe to a min-width media query. Returns `null` until mounted so SSR
 * and the first client paint can avoid mounting both mobile and desktop trees.
 */
export function useMinWidth(px: number): boolean | null {
  const [matches, setMatches] = useState<boolean | null>(null);

  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${px}px)`);
    const sync = () => setMatches(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [px]);

  return matches;
}
