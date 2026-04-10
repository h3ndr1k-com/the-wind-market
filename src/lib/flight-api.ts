// src/lib/flight-api.ts
// SERVER-ONLY: Never import this file from a client component or hook.
// KIWI_TEQUILA_API_KEY is consumed here. It never leaves this module.

import { FlightPrice } from "@/types";

// --- Config ---
const KIWI_BASE_URL =
  process.env.KIWI_TEQUILA_BASE_URL ?? "https://api.tequila.kiwi.com";
const KIWI_API_KEY = process.env.KIWI_TEQUILA_API_KEY ?? "";

// --- In-memory cache (mirrors wind-api.ts pattern) ---
interface CachedEntry {
  result: FlightPrice | null;
  reason?: string; // "no_results" | "api_error" | "mock"
  fetchedAt: number;
}

const FLIGHT_CACHE = new Map<string, CachedEntry>();
const FLIGHT_CACHE_TTL = 10 * 60 * 1000; // 10 minutes

// Monotonically increasing call counter for OBS-01 logging.
let callCount = 0;

// --- Cache key builder ---
function buildCacheKey(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string
): string {
  return [origin, destination, depart, returnDate ?? "OW", adults, currency]
    .join("|")
    .toUpperCase();
}

// --- Date format helper ---
// Kiwi Tequila uses dd/mm/yyyy, not ISO YYYY-MM-DD.
function toKiwiDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// --- Mock price generator ---
// Returns a realistic-looking price when no API key is configured.
// Deterministic per route so the same query returns the same mock price.
function generateMockPrice(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  currency: string
): FlightPrice {
  // Simple hash for deterministic pricing: sum char codes
  const seed =
    (origin + destination + depart).split("").reduce((s, c) => s + c.charCodeAt(0), 0) % 400;
  const amount = (120 + seed).toFixed(2); // €120–€520 range

  return {
    amount,
    currency,
    isRoundTrip: returnDate !== undefined,
    deepLinkUrl: `https://www.kiwi.com/en/search/results/${origin}/${destination}/${depart}`,
    flightOfferId: `mock-${origin}-${destination}-${depart}`,
    lastTicketingDate: null,
  };
}

// --- Main exported function ---
export async function fetchCheapestPrice(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string
): Promise<{
  price: FlightPrice | null;
  reason?: string;
  cachedAt: string;
  stale: boolean;
}> {
  const cacheKey = buildCacheKey(
    origin,
    destination,
    depart,
    returnDate,
    adults,
    currency
  );
  const now = Date.now();
  const cached = FLIGHT_CACHE.get(cacheKey);

  if (cached && now - cached.fetchedAt < FLIGHT_CACHE_TTL) {
    const stale = now - cached.fetchedAt > FLIGHT_CACHE_TTL * 0.9;
    console.log(
      `[kiwi] cache_hit=true origin=${origin} dest=${destination} depart=${depart} age_ms=${now - cached.fetchedAt}`
    );
    return {
      price: cached.result,
      reason: cached.reason,
      cachedAt: new Date(cached.fetchedAt).toISOString(),
      stale,
    };
  }

  // --- Mock mode: no API key configured ---
  if (!KIWI_API_KEY) {
    console.log(
      `[kiwi] mock=true origin=${origin} dest=${destination} depart=${depart} (no KIWI_TEQUILA_API_KEY set)`
    );
    const price = generateMockPrice(
      origin,
      destination,
      depart,
      returnDate,
      currency
    );
    FLIGHT_CACHE.set(cacheKey, {
      result: price,
      reason: "mock",
      fetchedAt: now,
    });
    return {
      price,
      reason: "mock",
      cachedAt: new Date(now).toISOString(),
      stale: false,
    };
  }

  // --- Live mode: call Kiwi Tequila ---
  callCount++;
  const callId = callCount;
  const start = Date.now();

  try {
    const params = new URLSearchParams({
      fly_from: origin,
      fly_to: destination,
      date_from: toKiwiDate(depart),
      date_to: toKiwiDate(depart),
      adults: String(adults),
      curr: currency,
      sort: "price",
      limit: "1",
      flight_type: returnDate ? "round" : "oneway",
    });
    if (returnDate) {
      params.set("return_from", toKiwiDate(returnDate));
      params.set("return_to", toKiwiDate(returnDate));
    }

    const res = await fetch(`${KIWI_BASE_URL}/v2/search?${params}`, {
      headers: { apikey: KIWI_API_KEY },
    });

    const latencyMs = Date.now() - start;

    if (!res.ok) {
      throw new Error(`Kiwi API returned ${res.status}`);
    }

    const json = (await res.json()) as {
      data?: Array<{
        price: number;
        deep_link: string;
        booking_token: string;
      }>;
      currency?: string;
    };

    const results = json.data ?? [];

    console.log(
      `[kiwi] call#=${callId} origin=${origin} dest=${destination} depart=${depart}` +
        ` cache_hit=false results=${results.length} latency_ms=${latencyMs}`
    );

    if (results.length === 0) {
      FLIGHT_CACHE.set(cacheKey, {
        result: null,
        reason: "no_results",
        fetchedAt: now,
      });
      return {
        price: null,
        reason: "no_results",
        cachedAt: new Date(now).toISOString(),
        stale: false,
      };
    }

    const cheapest = results[0];
    const isRoundTrip = returnDate !== undefined;

    const price: FlightPrice = {
      amount: String(cheapest.price),
      currency: json.currency ?? currency,
      isRoundTrip,
      deepLinkUrl: cheapest.deep_link,
      flightOfferId: cheapest.booking_token,
      lastTicketingDate: null,
    };

    FLIGHT_CACHE.set(cacheKey, { result: price, fetchedAt: now });
    return { price, cachedAt: new Date(now).toISOString(), stale: false };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const errorMsg =
      err instanceof Error ? err.message : "Unknown Kiwi error";
    console.error(
      `[kiwi] call#=${callId} origin=${origin} dest=${destination} depart=${depart}` +
        ` cache_hit=false error="${errorMsg}" latency_ms=${latencyMs}`
    );

    // Cache the error to prevent retry storms (FLAPI-05)
    FLIGHT_CACHE.set(cacheKey, {
      result: null,
      reason: "api_error",
      fetchedAt: now,
    });

    throw new Error("flight_api_unavailable");
  }
}
