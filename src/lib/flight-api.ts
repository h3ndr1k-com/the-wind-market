// src/lib/flight-api.ts
// SERVER-ONLY: Never import this file from a client component or hook.
// DUFFEL_ACCESS_TOKEN is consumed here. It never leaves this module.

import { FlightPrice } from "@/types";
import { fetchAmadeusCheapestOffer } from "@/lib/amadeus";
import { fetchSerpapiCheapestOffer, SERPAPI_CONFIGURED } from "@/lib/serpapi-flights";

// --- Config ---
const DUFFEL_BASE_URL = "https://api.duffel.com";
const DUFFEL_TOKEN = process.env.DUFFEL_ACCESS_TOKEN ?? "";
const DUFFEL_VERSION = process.env.DUFFEL_API_VERSION ?? "v2";

// Duffel test tokens (`duffel_test_*`) return fictional "Duffel Airways"
// offers at arbitrary prices for sandbox testing. They must NEVER reach
// users — even as a fallback. We treat the chain as "Duffel-disabled"
// whenever the token starts with the test prefix, so empty SerpAPI/Amadeus
// results show "—" instead of a fake price.
// Live tokens (duffel_live_*) are always honored. Test tokens (duffel_test_*)
// are honored ONLY in non-production builds so sandbox fares can never leak
// to real users on Vercel. In dev this lets us iterate on the UI against
// real Duffel offers while a live key is pending.
const DUFFEL_IS_LIVE =
  !!DUFFEL_TOKEN &&
  (!DUFFEL_TOKEN.startsWith("duffel_test_") || process.env.NODE_ENV !== "production");

// Source-of-truth chain for live prices:
//   1. SerpAPI Google Flights — the same prices users see on google.com/flights.
//      Best accuracy, no booking. Free 250/mo, scaling to paid above that.
//   2. Amadeus Self-Service — broader GDS coverage than Duffel for legacy/intl
//      carriers. Sign-ups are closed to new indie devs (May 2026), but kept
//      wired up for any account that already has keys.
//   3. Duffel LIVE — last-resort fallback. Only reached when token is a real
//      live token; test tokens are skipped to avoid showing sandbox prices.
//
// First source that returns a non-null offer wins. Each source is independently
// gated by its env var so a missing key just skips that source silently.
const AMADEUS_CONFIGURED = !!process.env.AMADEUS_CLIENT_ID;

// --- In-memory cache (mirrors wind-api.ts pattern) ---
interface CachedEntry {
  result: FlightPrice | null;
  reason?: string; // "no_results" | "api_error" | "mock"
  fetchedAt: number;
}

const FLIGHT_CACHE = new Map<string, CachedEntry>();
// Successful price → 6h TTL. Kite-trip flights are planned weeks ahead and
// the cheapest fare for a given route+date doesn't materially shift hour-to-
// hour. Bumped from 10min after we observed 234 SerpAPI calls in a single
// testing session — most of which were re-fetches of routes already priced.
const FLIGHT_CACHE_TTL = 6 * 60 * 60 * 1000; // 6 hours
// Null result (no flights / route doesn't exist) → 24h TTL. A niche airport
// like YGR or HYA isn't going to spontaneously gain Google Flights inventory,
// and "successful but empty" still costs an API call. Cache the nothing.
const FLIGHT_CACHE_NULL_TTL = 24 * 60 * 60 * 1000; // 24 hours

function ttlFor(entry: CachedEntry): number {
  return entry.result === null ? FLIGHT_CACHE_NULL_TTL : FLIGHT_CACHE_TTL;
}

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
// Used only when no real provider is configured (Duffel/SerpAPI keys missing
// or being debugged). Marked isMock=true so the UI can warn the user.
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
  // One-way mock: €120-€520. Round-trip mock: roughly 1.7× one-way (the
  // real-world ratio is closer to 1.6-1.9× depending on direction-of-travel
  // pricing tricks). Keeps the demo realistic enough to test the UI without
  // pretending it's a real fare.
  const oneWay = 120 + seed;
  const amount = (returnDate ? Math.round(oneWay * 1.7) : oneWay).toFixed(2);

  // Deterministic but believable outbound metadata so /flights doesn't show
  // "—" everywhere when running on mock prices. Real Duffel responses
  // overwrite these with actual segments.
  const carriers = [
    { name: "Air Canada", iata: "AC" },
    { name: "Lufthansa", iata: "LH" },
    { name: "TAP Air Portugal", iata: "TP" },
    { name: "United Airlines", iata: "UA" },
    { name: "Iberia", iata: "IB" },
    { name: "KLM", iata: "KL" },
  ];
  const carrier = carriers[seed % carriers.length];
  const stops = seed % 3 === 0 ? 0 : seed % 4 === 0 ? 2 : 1;
  // 5h-14h depending on route hash; rough proxy for "long-haul vs short-haul"
  const durationMin = 300 + ((seed * 7) % 540);
  // Pick a believable departure time between 06:00 and 22:00
  const hour = 6 + (seed % 16);
  const departIso = `${depart}T${String(hour).padStart(2, "0")}:${String((seed * 3) % 60).padStart(2, "0")}:00Z`;

  return {
    amount,
    currency,
    isRoundTrip: returnDate !== undefined,
    isMock: true,
    deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate),
    flightOfferId: `mock-${origin}-${destination}-${depart}`,
    lastTicketingDate: null,
    outboundStops: stops,
    outboundDurationMin: durationMin,
    outboundDepartTime: departIso,
    carrier: carrier.name,
    carrierIata: carrier.iata,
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

  if (cached && now - cached.fetchedAt < ttlFor(cached)) {
    const ttl = ttlFor(cached);
    const stale = now - cached.fetchedAt > ttl * 0.9;
    console.log(
      `[flight-api] cache_hit origin=${origin} dest=${destination} depart=${depart} age_min=${Math.round((now - cached.fetchedAt) / 60000)} ttl_h=${Math.round(ttl / 3600000)} ${cached.result === null ? "(empty)" : "(price)"}`
    );
    return {
      price: cached.result,
      reason: cached.reason,
      cachedAt: new Date(cached.fetchedAt).toISOString(),
      stale,
    };
  }

  // --- Primary source: SerpAPI Google Flights ---
  // Same prices as google.com/flights — the cross-check users do anyway. When
  // SerpAPI is missing or quota-exhausted, we fall through to Amadeus, then
  // Duffel. When none are configured, we land in mock mode at the bottom.
  if (SERPAPI_CONFIGURED) {
    try {
      const offer = await fetchSerpapiCheapestOffer(
        origin,
        destination,
        depart,
        returnDate,
        adults,
        currency
      );
      if (offer) {
        const price: FlightPrice = {
          amount: offer.amount,
          currency: offer.currency,
          isRoundTrip: returnDate !== undefined,
          deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate),
          flightOfferId: offer.offerId,
          lastTicketingDate: offer.lastTicketingDate,
          outboundStops: offer.outboundStops,
          outboundDurationMin: offer.outboundDurationMin,
          outboundDepartTime: offer.outboundDepartTime,
          carrier: offer.carrier,
          carrierIata: offer.carrierIata,
        };
        FLIGHT_CACHE.set(cacheKey, { result: price, fetchedAt: now });
        return { price, cachedAt: new Date(now).toISOString(), stale: false };
      }
      // SerpAPI returned null — fall through to Amadeus.
      console.log(
        `[serpapi] empty origin=${origin} dest=${destination} depart=${depart} — falling back to Amadeus/Duffel`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown";
      console.warn(
        `[serpapi] error origin=${origin} dest=${destination} depart=${depart} msg=${msg} — falling back to Amadeus/Duffel`
      );
    }
  }

  // --- Secondary source: Amadeus Self-Service ---
  // Broader GDS inventory than Duffel for legacy/intl carriers. Skipped
  // when no credentials configured (the typical case post-2025 since
  // Amadeus closed self-service signup).
  if (AMADEUS_CONFIGURED) {
    try {
      const offer = await fetchAmadeusCheapestOffer(
        origin,
        destination,
        depart,
        returnDate,
        adults,
        currency
      );
      if (offer) {
        const price: FlightPrice = {
          amount: offer.amount,
          currency: offer.currency,
          isRoundTrip: returnDate !== undefined,
          deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate),
          flightOfferId: offer.offerId,
          lastTicketingDate: offer.lastTicketingDate,
          outboundStops: offer.outboundStops,
          outboundDurationMin: offer.outboundDurationMin,
          outboundDepartTime: offer.outboundDepartTime,
          carrier: offer.carrier,
          carrierIata: offer.carrierIata,
        };
        FLIGHT_CACHE.set(cacheKey, { result: price, fetchedAt: now });
        return { price, cachedAt: new Date(now).toISOString(), stale: false };
      }
      // Amadeus returned null — log and fall through to Duffel as backup.
      console.log(
        `[amadeus] empty origin=${origin} dest=${destination} depart=${depart} — falling back to Duffel`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown";
      console.warn(
        `[amadeus] error origin=${origin} dest=${destination} depart=${depart} msg=${msg} — falling back to Duffel`
      );
    }
  }

  // --- No live source remaining ---
  // Three sub-cases:
  //   (a) Duffel live → fall through to the Duffel block below
  //   (b) Duffel test token → return null (sandbox data must NOT be shown
  //       to users — that's what produced "Duffel Airways $62" for routes
  //       SerpAPI/Amadeus didn't have)
  //   (c) No Duffel token at all → mock for fresh-dev convenience
  if (!DUFFEL_IS_LIVE) {
    if (DUFFEL_TOKEN) {
      // Test token present, but we refuse to surface sandbox prices.
      console.log(
        `[flight-api] no_live_source origin=${origin} dest=${destination} depart=${depart} (Duffel is test-only; not shown)`
      );
      FLIGHT_CACHE.set(cacheKey, {
        result: null,
        reason: "no_source",
        fetchedAt: now,
      });
      return {
        price: null,
        reason: "no_source",
        cachedAt: new Date(now).toISOString(),
        stale: false,
      };
    }
    // Truly nothing configured — mock so a fresh dev still sees a populated UI.
    console.log(
      `[duffel] mock=true origin=${origin} dest=${destination} depart=${depart} (no API tokens configured)`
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

  // --- Last-resort source: Duffel LIVE (also v3 booking source) ---
  callCount++;
  const callId = callCount;
  const start = Date.now();

  try {
    // max_connections=1 caps each slice at one connection so we don't return
    // 3-stop, 18-hour itineraries just because they're a few dollars cheaper.
    // Without this, YYZ→AUA returns $287 for a multi-stop nightmare while the
    // realistic 1-stop or nonstop price is $700+. Set per-slice (Duffel API).
    const slices: Array<{ origin: string; destination: string; departure_date: string; max_connections: number }> = [
      { origin, destination, departure_date: depart, max_connections: 1 },
    ];
    if (returnDate) {
      slices.push({ origin: destination, destination: origin, departure_date: returnDate, max_connections: 1 });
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
