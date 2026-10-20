"use client";

import { useEffect, useState } from "react";
import { rateFromFxTable } from "@/lib/fx-math";

type FxTable = { base: string; rates: Record<string, number> };

let cachedTable: FxTable | null = null;
let inflight: Promise<FxTable | null> | null = null;

async function loadFxTable(): Promise<FxTable | null> {
  if (cachedTable) return cachedTable;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch("/api/fx");
      if (!res.ok) return null;
      const json = (await res.json()) as FxTable;
      if (!json?.base || !json?.rates) return null;
      cachedTable = json;
      return cachedTable;
    } catch {
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * Convert a USD modeled estimate into the trip display currency.
 * Shared module cache — every DestinationCard reuses one /api/fx fetch.
 * Falls back to the USD amount when FX is unavailable (rare cold miss).
 *
 * `converting` is derived (no sync setState in effects) so lint stays clean.
 */
export function useConvertUsd(
  amountUsd: number | null | undefined,
  targetCurrency: string,
): { amount: number | null; currency: string; converting: boolean } {
  const target = (targetCurrency || "USD").toUpperCase();
  const [table, setTable] = useState<FxTable | null>(cachedTable);
  const needsFx =
    amountUsd != null && Number.isFinite(amountUsd) && target !== "USD";
  const converting = needsFx && table == null;

  useEffect(() => {
    if (!needsFx) return;
    let active = true;
    // Always go through loadFxTable — hits module cache or one shared fetch.
    // setState only in the promise callback (not sync in the effect body).
    void loadFxTable().then((t) => {
      if (!active) return;
      setTable(t);
    });
    return () => {
      active = false;
    };
  }, [needsFx, target]);

  if (amountUsd == null || !Number.isFinite(amountUsd)) {
    return { amount: null, currency: target, converting: false };
  }
  if (target === "USD") {
    return { amount: amountUsd, currency: "USD", converting: false };
  }
  if (!table) {
    // Keep showing USD until rates land — better than a blank chip.
    return { amount: amountUsd, currency: "USD", converting };
  }
  const rate = rateFromFxTable("USD", target, table);
  if (rate == null) {
    return { amount: amountUsd, currency: "USD", converting: false };
  }
  return { amount: amountUsd * rate, currency: target, converting: false };
}
