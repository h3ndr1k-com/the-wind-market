"use client";

import { useProfile } from "@/hooks/useProfile";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { currencyForAirport, FALLBACK_CURRENCY } from "@/lib/airport-currencies";

// Resolves the effective currency for any flight price lookup.
//
// Priority (highest first):
//   1. profile.preferences.currency  — explicit user choice in Preferences
//   2. derived from origin airport   — Montreal/YUL → CAD, Sydney/SYD → AUD, etc.
//   3. FALLBACK_CURRENCY ("EUR")     — final safety net for unknown airports
//
// `source` is exposed so the UI can label the chip ("Auto · CAD" vs "CAD")
// and so we can show a hint in Preferences ("Auto-detected from your origin").
export type CurrencySource = "preference" | "auto" | "fallback";

export interface UseCurrencyResult {
  currency: string;        // ISO 4217 code, always non-empty
  source: CurrencySource;
  isAuto: boolean;         // convenience: source !== "preference"
}

export function useCurrency(): UseCurrencyResult {
  const { profile, mounted } = useProfile();
  const { origin } = useOriginAirport();

  // Before mount we'd render the fallback briefly. That would cause a flash on
  // pages that show prices early. Components calling useCurrency should pair
  // this with their existing `mounted` skeleton; the resolution itself is fine.
  void mounted;

  const explicit = profile.preferences?.currency;
  if (explicit) {
    return { currency: explicit, source: "preference", isAuto: false };
  }

  if (origin) {
    const derived = currencyForAirport(origin);
    if (derived !== FALLBACK_CURRENCY) {
      return { currency: derived, source: "auto", isAuto: true };
    }
  }

  return { currency: FALLBACK_CURRENCY, source: "fallback", isAuto: true };
}
