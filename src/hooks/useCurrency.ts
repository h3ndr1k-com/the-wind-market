"use client";

import { useProfile } from "@/hooks/useProfile";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import { currencyForAirport, FALLBACK_CURRENCY } from "@/lib/airport-currencies";
import { currencyForLocale } from "@/lib/locale-currencies";

// Resolves the effective currency for any flight price lookup.
//
// Priority (highest first):
//   1. profile.preferences.currency  — explicit user choice in Preferences
//   2. browser locale → currency      — captures the user's home / card context
//                                       (a Canadian-locale browser pays in CAD
//                                       even when origin is JFK)
//   3. origin airport → currency      — fallback when locale is generic/unknown
//   4. FALLBACK_CURRENCY ("EUR")      — final safety net
//
// `source` is exposed so the UI can label the chip ("Auto · CAD (locale)" vs
// "Auto · CAD (YUL)") and so we can show a hint in Preferences explaining
// where the auto-detected value came from.
export type CurrencySource = "preference" | "locale" | "origin" | "fallback";

export interface UseCurrencyResult {
  currency: string;        // ISO 4217 code, always non-empty
  source: CurrencySource;
  isAuto: boolean;         // convenience: source !== "preference"
  // Human-readable hint about which signal drove the auto-detection. Empty
  // string when source is "preference" (no auto-detection happened).
  signalLabel: string;
}

// SSR-safe locale read. `navigator.language` is undefined on the server;
// we fall back to null which makes the locale tier silently skip.
function readNavigatorLocale(): string | null {
  if (typeof navigator === "undefined") return null;
  return navigator.language ?? null;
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
    return {
      currency: explicit,
      source: "preference",
      isAuto: false,
      signalLabel: "",
    };
  }

  // Tier 2: browser locale. Captures the user's configured home context.
  const locale = readNavigatorLocale();
  const localeCurrency = currencyForLocale(locale);
  if (localeCurrency) {
    return {
      currency: localeCurrency,
      source: "locale",
      isAuto: true,
      signalLabel: `from your locale (${locale})`,
    };
  }

  // Tier 3: origin airport.
  if (origin) {
    const derived = currencyForAirport(origin);
    if (derived !== FALLBACK_CURRENCY) {
      return {
        currency: derived,
        source: "origin",
        isAuto: true,
        signalLabel: `from origin ${origin}`,
      };
    }
  }

  return {
    currency: FALLBACK_CURRENCY,
    source: "fallback",
    isAuto: true,
    signalLabel: "fallback default",
  };
}
