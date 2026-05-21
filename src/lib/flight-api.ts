// src/lib/flight-api.ts
// SERVER-ONLY: Never import this file from a client component or hook.
// DUFFEL_ACCESS_TOKEN is consumed here. It never leaves this module.

import { FlightPrice } from "@/types";
import { fetchAmadeusCheapestOffer } from "@/lib/amadeus";
import { convertAmount, decimalPlacesFor } from "@/lib/fx-rates";
import { logFlightPrice } from "@/lib/flight-price-history";
import { lookupFlightEstimate } from "@/lib/flight-estimates";

// --- Config ---
const DUFFEL_BASE_URL = "https://api.duffel.com";
const DUFFEL_TOKEN = process.env.DUFFEL_ACCESS_TOKEN ?? "";
const DUFFEL_VERSION = process.env.DUFFEL_API_VERSION ?? "v2";

// Live tokens (duffel_live_*) are always honored. Test tokens (duffel_test_*)
// are honored ONLY in non-production builds so sandbox "Duffel Airways" fares
// can never leak to real users on Vercel. In dev this lets us iterate on the
// UI against real Duffel offers while a live key is pending.
const DUFFEL_IS_LIVE =
  !!DUFFEL_TOKEN &&
  (!DUFFEL_TOKEN.startsWith("duffel_test_") || process.env.NODE_ENV !== "production");

// Source-of-truth chain for live prices:
//   1. Duffel LIVE — primary. Real bookable inventory.
//   2. Amadeus Self-Service — fallback for routes Duffel doesn't cover.
//      Currently dormant: signups are closed to new indie devs (May 2026), so
//      AMADEUS_CONFIGURED is false in dev/prod until an enterprise account is
//      provisioned. Code stays wired so it activates the moment keys land.
//
// When Duffel returns no offer for a route and Amadeus is unconfigured, the
// chain falls through to mock prices in dev (no token) or "—" in prod
// (test token in prod is blocked above).
const AMADEUS_CONFIGURED = !!process.env.AMADEUS_CLIENT_ID;

// --- In-memory cache (mirrors wind-api.ts pattern) ---
interface CachedEntry {
  result: FlightPrice | null;
  reason?: string; // "no_results" | "api_error" | "mock"
  fetchedAt: number;
}

const FLIGHT_CACHE = new Map<string, CachedEntry>();
// Successful price → 24h TTL. Kite-trip flights are planned weeks ahead and
// the cheapest fare for a given route+date doesn't materially shift day to
// day either. Bumped to 24h ahead of the private-beta launch — with Duffel
// charging $0.005/excess search above the 1500:1 ratio, a 24h cache cuts
// call volume ~4x vs the previous 6h and keeps the beta burn near $9/mo.
const FLIGHT_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours
// Null result with reason="no_results" → 24h TTL. A niche airport like YGR
// or HYA isn't going to spontaneously gain Google Flights inventory, and
// "successful but empty" still costs an API call. Cache the nothing.
const FLIGHT_CACHE_NULL_TTL = 24 * 60 * 60 * 1000; // 24 hours
// Null result with reason="api_error" → 5min TTL. Duffel 503s and similar
// upstream failures are transient — caching them for 24h means a single
// hiccup blanks the deals page for the rest of the day. 5min lets the
// circuit breaker absorb a burst without trapping the user past recovery.
const FLIGHT_CACHE_ERROR_TTL = 5 * 60 * 1000; // 5 minutes

function ttlFor(entry: CachedEntry): number {
  if (entry.result !== null) return FLIGHT_CACHE_TTL;
  if (entry.reason === "api_error") return FLIGHT_CACHE_ERROR_TTL;
  return FLIGHT_CACHE_NULL_TTL;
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

  // --- Fallback source: Amadeus Self-Service ---
  // Reserved for future routes Duffel doesn't cover. Currently dormant —
  // signups closed post-May 2026 — so AMADEUS_CONFIGURED is false until an
  // enterprise account is provisioned. Kept wired so it activates the moment
  // keys land. NOTE: when Amadeus is re-enabled, move the Duffel block above
  // this so Duffel stays primary.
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
        // Same FX rationale as the Duffel block below: Amadeus may also
        // return offers in mixed currencies. Convert to user's preference
        // when possible; fall back to whatever Amadeus returned otherwise.
        let amAmount = offer.amount;
        let amCurrency = offer.currency;
        if (offer.currency.toUpperCase() !== currency.toUpperCase()) {
          const converted = await convertAmount(
            parseFloat(offer.amount),
            offer.currency,
            currency,
          );
          if (converted !== null && Number.isFinite(converted)) {
            amAmount = converted.toFixed(decimalPlacesFor(currency));
            amCurrency = currency;
          }
        }
        const price: FlightPrice = {
          amount: amAmount,
          currency: amCurrency,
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
        // Fire-and-forget historical log for HIST-01 deal detection.
        logFlightPrice({
          origin,
          destination,
          depart,
          returnDate,
          adults,
          currency: amCurrency,
          amount: parseFloat(amAmount),
          source: "amadeus",
        }).catch(() => {
          // swallow — already logged inside flight-price-history
        });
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
      // Duffel has no inventory for this route (thin GDS coverage — common for
      // small Caribbean airports like BON, regional Pacific hubs, etc).
      // Try the curated estimate table before giving up. If that misses too,
      // return null with a Skyscanner deep-link so the UI shows a CTA.
      const estimate = await lookupFlightEstimate(
        origin,
        destination,
        returnDate !== undefined,
        currency
      );
      if (estimate) {
        const estPrice: FlightPrice = {
          amount: estimate.amount,
          currency: estimate.currency,
          isRoundTrip: returnDate !== undefined,
          isEstimate: true,
          deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate),
          flightOfferId: `est-${origin}-${destination}-${depart}`,
          lastTicketingDate: null,
        };
        FLIGHT_CACHE.set(cacheKey, { result: estPrice, fetchedAt: now });
        logFlightPrice({
          origin,
          destination,
          depart,
          returnDate,
          adults,
          currency: estimate.currency,
          amount: parseFloat(estimate.amount),
          source: "estimate",
        }).catch(() => {});
        return { price: estPrice, cachedAt: new Date(now).toISOString(), stale: false };
      }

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

    // Duffel honors the request body's `currency` field as a *preference*,
    // not a guarantee. Some carriers (e.g., British Airways on transatlantic)
    // price in their fixed denomination (USD) regardless of what we ask for.
    // When that happens, convert via Frankfurter (ECB rates) so the chip
    // shows the user's chosen currency. If FX is unavailable (rate-limited,
    // unsupported currency pair), fall back to the Duffel-returned currency
    // — that's still honest, just less personalized.
    let finalAmount = cheapest.total_amount;
    let finalCurrency = cheapest.total_currency;
    if (cheapest.total_currency.toUpperCase() !== currency.toUpperCase()) {
      const converted = await convertAmount(
        parseFloat(cheapest.total_amount),
        cheapest.total_currency,
        currency,
      );
      if (converted !== null && Number.isFinite(converted)) {
        finalAmount = converted.toFixed(decimalPlacesFor(currency));
        finalCurrency = currency;
      } else {
        console.log(
          `[flight-api] fx_miss requested=${currency} duffel_returned=${cheapest.total_currency} — leaving as Duffel currency`
        );
      }
    }

    const price: FlightPrice = {
      amount: finalAmount,
      currency: finalCurrency,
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
    // Fire-and-forget historical log for HIST-01 deal detection.
    logFlightPrice({
      origin,
      destination,
      depart,
      returnDate,
      adults,
      currency: finalCurrency,
      amount: parseFloat(finalAmount),
      source: "duffel",
    }).catch(() => {
      // swallow — already logged inside flight-price-history
    });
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
