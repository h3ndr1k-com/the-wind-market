"use client";

import { useProfile } from "@/hooks/useProfile";
import { useOriginAirport } from "@/hooks/useOriginAirport";
import {
  currencyForAirportOrNull,
  FALLBACK_CURRENCY,
} from "@/lib/airport-currencies";
import { currencyForLocale } from "@/lib/locale-currencies";
import { currencyForCountryName } from "@/lib/airports";

// Resolves the effective currency for any flight price lookup.
//
// Priority (highest first):
//   1. profile.preferences.currency  — explicit user choice in Preferences
//   2. profile home base / airport   — explicit user statement ("I live in NZ")
//                                       beats any browser-locale guess.
//                                       Critical in incognito where locale
//                                       defaults to en-US regardless of geo.
//   3. origin airport → currency      — per-trip explicit country signal; a
//                                       user who selected YUL told us they
//                                       are in Canada more clearly than
//                                       navigator.language ever can (en-US
//                                       default on many Canadian browsers
//                                       would otherwise force USD).
//   4. browser locale → currency      — implicit signal when no origin / home
//   5. FALLBACK_CURRENCY ("EUR")      — final safety net
//
// `source` is exposed so the UI can label the chip ("Auto · CAD (locale)" vs
// "Auto · CAD (YUL)") and so we can show a hint in Preferences explaining
// where the auto-detected value came from.
export type CurrencySource = "preference" | "home" | "locale" | "origin" | "fallback";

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

/**
 * @param originOverride — when set (e.g. DealsClient's `?from=`-resolved
 *   trip origin), beats the airport stored in useOriginAirport. Keeps
 *   display currency aligned with the route being priced.
 */
export function useCurrency(originOverride?: string | null): UseCurrencyResult {
  const { profile, mounted } = useProfile();
  const { origin: storedOrigin } = useOriginAirport();
  const origin = (originOverride?.trim() || storedOrigin || "").toUpperCase() || "";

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

  // Tier 2: explicit home statement in profile. A user who typed
  // "Auckland, New Zealand" has told us more about their home context than
  // navigator.language ever will — especially in incognito where the locale
  // is a generic en-US regardless of the user's actual country.
  // Prefer homeAirport (set by the autocomplete picker) → currency by IATA.
  // Fall back to parsing the country tail of homeBase when the user typed
  // freely without picking an autocomplete suggestion.
  const homeAirport = profile.homeAirport?.toUpperCase();
  if (homeAirport) {
    // Use OrNull so EUR hubs (BER, CDG, …) are not mistaken for the
    // unknown-airport fallback and skipped — that bug let en-US locale
    // force USD for Berlin origins.
    const fromAirport = currencyForAirportOrNull(homeAirport);
    if (fromAirport) {
      return {
        currency: fromAirport,
        source: "home",
        isAuto: true,
        signalLabel: `from home base (${homeAirport})`,
      };
    }
  }
  // "Auckland, New Zealand" → country = "New Zealand"
  const countryFromHomeBase = profile.homeBase?.split(",").pop()?.trim();
  const fromCountry = currencyForCountryName(countryFromHomeBase);
  if (fromCountry) {
    return {
      currency: fromCountry,
      source: "home",
      isAuto: true,
      signalLabel: `from home base (${countryFromHomeBase})`,
    };
  }

  // Tier 3: origin airport. Explicit country signal from the current search
  // (user picked YUL → Canada, BER → EUR). Beats browser locale, which on
  // many browsers defaults to en-US and otherwise forces USD even for
  // European origins. Must use OrNull: currencyForAirport returns EUR for
  // both BER and unknown codes, and skipping EUR-equals-fallback was the
  // Berlin-shows-dollars bug.
  if (origin) {
    const derived = currencyForAirportOrNull(origin);
    if (derived) {
      return {
        currency: derived,
        source: "origin",
        isAuto: true,
        signalLabel: `from origin ${origin}`,
      };
    }
  }

  // Tier 4: browser locale. Implicit signal when no origin / home is declared.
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

  return {
    currency: FALLBACK_CURRENCY,
    source: "fallback",
    isAuto: true,
    signalLabel: "fallback default",
  };
}
