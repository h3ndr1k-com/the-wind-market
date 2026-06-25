"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Keeps a boolean truthy for at least `minMs` once it flips to true.
 * Without this, fast-resolving loads (cached data, sub-200ms API) cause
 * loaders to flash for one frame — visually jarring and worse than no
 * loader at all. With it, the loader is guaranteed to be perceivable.
 */
export function useMinDuration(active: boolean, minMs = 800): boolean {
  const [show, setShow] = useState(active);
  // Start null and stamp the clock in the effect, never during render —
  // calling performance.now() in the render body is non-deterministic and the
  // effect below already initializes it on the first active render.
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    if (active) {
      if (startedAt.current === null) startedAt.current = performance.now();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the effect is the source of `show`; it turns the loader on when `active` flips true.
      setShow(true);
      return;
    }
    if (startedAt.current === null) {
      setShow(false);
      return;
    }
    const elapsed = performance.now() - startedAt.current;
    const remaining = Math.max(0, minMs - elapsed);
    if (remaining === 0) {
      startedAt.current = null;
      setShow(false);
      return;
    }
    const id = window.setTimeout(() => {
      startedAt.current = null;
      setShow(false);
    }, remaining);
    return () => window.clearTimeout(id);
  }, [active, minMs]);

  return show;
}
