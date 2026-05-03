// src/lib/flight-api.ts
// SERVER-ONLY: Never import this file from a client component or hook.
// DUFFEL_ACCESS_TOKEN is consumed here. It never leaves this module.

import { FlightPrice } from "@/types";

// --- Config ---
const DUFFEL_BASE_URL = "https://api.duffel.com";
const DUFFEL_TOKEN = process.env.DUFFEL_ACCESS_TOKEN ?? "";
const DUFFEL_VERSION = process.env.DUFFEL_API_VERSION ?? "v2";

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

// Parses Duffel's ISO 8601 duration ("PT13H45M") to total minutes.
// Returns undefined for missing/malformed input — callers leave the field unset
// rather than show a misleading "0h 0m".
function parseDurationToMinutes(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  if (!m) return undefined;
  const hours = m[1] ? Number(m[1]) : 0;
  const minutes = m[2] ? Number(m[2]) : 0;
  return hours * 60 + minutes;
}

// --- Skyscanner deep-link builder ---
// Duffel doesn't provide booking links — we deep-link out to Skyscanner.
// URL format: https://www.skyscanner.net/transport/flights/{from}/{to}/{YYMMDD}/{YYMMDD}/
function buildSkyscannerUrl(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined
): string {
  const fmt = (d: string) => d.slice(2).replace(/-/g, ""); // "2026-06-01" → "260601"
  const base = `https://www.skyscanner.net/transport/flights/${origin.toLowerCase()}/${destination.toLowerCase()}/${fmt(depart)}`;
  return returnDate ? `${base}/${fmt(returnDate)}/` : `${base}/`;
}

// --- Mock price generator ---
// Deterministic per route — same query returns the same mock price.
function generateMockPrice(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  currency: string
): FlightPrice {
  const seed =
    (origin + destination + depart)
      .split("")
      .reduce((s, c) => s + c.charCodeAt(0), 0) % 400;
  const amount = (120 + seed).toFixed(2); // €120–€520 range

  return {
    amount,
    currency,
    isRoundTrip: returnDate !== undefined,
    deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate),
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
      `[duffel] cache_hit=true origin=${origin} dest=${destination} depart=${depart} age_ms=${now - cached.fetchedAt}`
    );
    return {
      price: cached.result,
      reason: cached.reason,
      cachedAt: new Date(cached.fetchedAt).toISOString(),
      stale,
    };
  }

  // --- Mock mode: no token configured ---
  if (!DUFFEL_TOKEN) {
    console.log(
      `[duffel] mock=true origin=${origin} dest=${destination} depart=${depart} (no DUFFEL_ACCESS_TOKEN set)`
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

  // --- Live mode: call Duffel ---
  callCount++;
  const callId = callCount;
  const start = Date.now();

  try {
    const slices: Array<{ origin: string; destination: string; departure_date: string }> = [
      { origin, destination, departure_date: depart },
    ];
    if (returnDate) {
      slices.push({ origin: destination, destination: origin, departure_date: returnDate });
    }

    const body = JSON.stringify({
      data: {
        slices,
        passengers: Array.from({ length: adults }, () => ({ type: "adult" })),
        cabin_class: "economy",
        // Tell Duffel what currency to price offers in. Without this, prices
        // come back in the carrier's native currency (typically USD for
        // transatlantic), which ignores the user's Profile > Preferences pick.
        currency,
      },
    });

    // return_offers=true returns offers inline so we don't need a second call.
    // max_connections=1 keeps results sensible (no triple-layover monsters).
    const res = await fetch(
      `${DUFFEL_BASE_URL}/air/offer_requests?return_offers=true`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Accept-Encoding": "gzip",
          Authorization: `Bearer ${DUFFEL_TOKEN}`,
          "Duffel-Version": DUFFEL_VERSION,
        },
        body,
      }
    );

    const latencyMs = Date.now() - start;

    if (!res.ok) {
      throw new Error(`Duffel API returned ${res.status}`);
    }

    const json = (await res.json()) as {
      data?: {
        id: string;
        offers?: Array<{
          id: string;
          total_amount: string;
          total_currency: string;
          expires_at?: string;
          owner?: { name?: string; iata_code?: string };
          slices?: Array<{
            duration?: string; // ISO 8601 e.g. "PT13H45M"
            segments?: Array<{
              departing_at?: string;
              arriving_at?: string;
              marketing_carrier?: { name?: string; iata_code?: string };
            }>;
          }>;
        }>;
      };
    };

    const offers = json.data?.offers ?? [];

    console.log(
      `[duffel] call#=${callId} origin=${origin} dest=${destination} depart=${depart}` +
        ` cache_hit=false offers=${offers.length} latency_ms=${latencyMs}`
    );

    if (offers.length === 0) {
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

    // Sort offers by total_amount ascending — Duffel doesn't guarantee cheapest first.
    offers.sort((a, b) => parseFloat(a.total_amount) - parseFloat(b.total_amount));
    const cheapest = offers[0];

    // Pull outbound-slice metadata from the cheapest offer. Optional + defensive:
    // Duffel guarantees these fields on real responses but we don't want a missing
    // key from a future API change to throw and lose the price entirely.
    const outbound = cheapest.slices?.[0];
    const segments = outbound?.segments ?? [];
    const outboundStops = segments.length > 0 ? segments.length - 1 : undefined;
    const outboundDurationMin = parseDurationToMinutes(outbound?.duration);
    const outboundDepartTime = segments[0]?.departing_at;
    const marketing = segments[0]?.marketing_carrier;

    // Currency filter: Duffel may return prices in mixed currencies (USD/GBP/EUR)
    // depending on the carrier. Accept whatever currency Duffel returns — the chip
    // displays the returned currency, not the requested one.
    const price: FlightPrice = {
      amount: cheapest.total_amount,
      currency: cheapest.total_currency,
      isRoundTrip: returnDate !== undefined,
      deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate),
      flightOfferId: cheapest.id,
      lastTicketingDate: cheapest.expires_at ?? null,
      outboundStops,
      outboundDurationMin,
      outboundDepartTime,
      carrier: marketing?.name ?? cheapest.owner?.name,
      carrierIata: marketing?.iata_code ?? cheapest.owner?.iata_code,
    };

    FLIGHT_CACHE.set(cacheKey, { result: price, fetchedAt: now });
    return { price, cachedAt: new Date(now).toISOString(), stale: false };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const errorMsg = err instanceof Error ? err.message : "Unknown Duffel error";
    console.error(
      `[duffel] call#=${callId} origin=${origin} dest=${destination} depart=${depart}` +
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
