"use client";

import { useProfile } from "@/hooks/useProfile";
import {
  currencyForAirport,
  currencyForAirportOrNull,
  FALLBACK_CURRENCY,
} from "@/lib/airport-currencies";
import { currencyForLocale } from "@/lib/locale-currencies";
import { currencyForCountryName } from "@/lib/airports";
import type { UseCurrencyResult } from "@/hooks/useCurrency";
import type { UserProfile } from "@/types";

function readNavigatorLocale(): string | null {
  if (typeof navigator === "undefined") return null;
  return navigator.language ?? null;
}

/**
 * Currency for the /deals experience. Differs from useCurrency by prioritising
 * the trip origin airport over profile home base — a user flying from Berlin
 * should see EUR even when their saved home base is Montreal.
 *
 * Priority:
 *   1. explicit override (filter / URL)
 *   2. profile.preferences.currency
 *   3. origin airport
 *   4. profile home base
 *   5. browser locale
 *   6. FALLBACK_CURRENCY
 */
export function resolveDealsCurrency(
  origin: string,
  override: string | null,
  profile: Pick<UserProfile, "preferences" | "homeAirport" | "homeBase">,
): UseCurrencyResult {
  if (override) {
    return {
      currency: override.toUpperCase(),
      source: "preference",
      isAuto: false,
      signalLabel: "",
    };
  }

  const explicit = profile.preferences?.currency;
  if (explicit) {
    return {
      currency: explicit,
      source: "preference",
      isAuto: false,
      signalLabel: "",
    };
  }

  const originCode = origin?.toUpperCase();
  if (originCode) {
    const fromOrigin = currencyForAirport(originCode);
    return {
      currency: fromOrigin,
      source: "origin",
      isAuto: true,
      signalLabel: `from origin ${originCode}`,
    };
  }

  const homeAirport = profile.homeAirport?.toUpperCase();
  if (homeAirport) {
    // OrNull: EUR hubs (CDG, BER, …) are real homes, not the unknown fallback.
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

export function useDealsCurrency(
  origin: string,
  override: string | null,
): UseCurrencyResult {
  const { profile } = useProfile();
  return resolveDealsCurrency(origin, override, profile);
}
