"use client";

import { useEffect, useMemo, useState } from "react";

/** Converts a USD amount into the user's display currency for estimate fallbacks. */
export function useUsdConversion(
  usd: number | null | undefined,
  targetCurrency: string,
): { amount: number | null; loading: boolean } {
  const to = targetCurrency.toUpperCase();
  const immediate = useMemo(() => {
    if (usd == null || !Number.isFinite(usd) || usd <= 0) {
      return { skip: true as const, amount: null as number | null };
    }
    if (to === "USD") {
      return { skip: true as const, amount: Math.round(usd) };
    }
    return { skip: false as const, amount: null as number | null };
  }, [usd, to]);

  const [fetched, setFetched] = useState<{
    key: string;
    amount: number | null;
    loading: boolean;
  }>({ key: "", amount: null, loading: false });

  useEffect(() => {
    if (immediate.skip || usd == null) return;
    const key = `${usd}|${to}`;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag before async FX fetch
    setFetched({ key, amount: null, loading: true });

    const url = new URL("/api/fx/convert", window.location.origin);
    url.searchParams.set("amount", String(usd));
    url.searchParams.set("from", "USD");
    url.searchParams.set("to", to);

    fetch(url.toString())
      .then(async (res) => {
        if (!res.ok) return null;
        const json = (await res.json()) as { amount?: number };
        return typeof json.amount === "number" ? json.amount : null;
      })
      .then((value) => {
        if (cancelled) return;
        setFetched({ key, amount: value, loading: false });
      })
      .catch(() => {
        if (!cancelled) setFetched({ key, amount: null, loading: false });
      });

    return () => {
      cancelled = true;
    };
  }, [immediate.skip, usd, to]);

  if (immediate.skip) {
    return { amount: immediate.amount, loading: false };
  }

  const key = `${usd}|${to}`;
  if (fetched.key !== key) {
    return { amount: null, loading: true };
  }
  return { amount: fetched.amount, loading: fetched.loading };
}
