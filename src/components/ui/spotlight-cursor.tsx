"use client";

import { useEffect } from "react";

export function SpotlightCursor() {
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const root = document.documentElement;
      root.style.setProperty("--cursor-x", e.clientX.toFixed(0));
      root.style.setProperty("--cursor-y", e.clientY.toFixed(0));
      root.style.setProperty(
        "--cursor-xp",
        (e.clientX / window.innerWidth).toFixed(3),
      );
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => document.removeEventListener("pointermove", onMove);
  }, []);
  return null;
}
