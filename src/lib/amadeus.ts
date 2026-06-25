// src/lib/amadeus.ts
// SERVER-ONLY: Amadeus Self-Service API client.
// Used ONLY for historical price analytics (Duffel handles live prices + booking).
// Docs: https://developers.amadeus.com/self-service/category/flights/api-doc/flight-price-analysis
//
// Never import this file from a client component or hook. The client secret
// must never cross the network to a browser.

const AMADEUS_BASE_URL =
  process.env.AMADEUS_HOSTNAME === "production"
    ? "https://api.amadeus.com"
    : "https://test.api.amadeus.com";

const CLIENT_ID = process.env.AMADEUS_CLIENT_ID ?? "";
const CLIENT_SECRET = process.env.AMADEUS_CLIENT_SECRET ?? "";

// --- OAuth2 token cache ---
// Amadeus tokens live ~30 min. We cache per-process; Vercel serverless
// instances amortize the refresh across many requests on a warm lambda.
interface CachedToken {
  accessToken: string;
  expiresAt: number; // epoch ms
}

let tokenCache: CachedToken | null = null;

async function getAccessToken(): Promise<string | null> {
  if (!CLIENT_ID || !CLIENT_SECRET) return null;

  const now = Date.now();
  // Reuse cached token if it has ≥ 60s of life left.
  if (tokenCache && tokenCache.expiresAt - 60_000 > now) {
    return tokenCache.accessToken;
  }

  const res = await fetch(`${AMADEUS_BASE_URL}/v1/security/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    }).toString(),
  });

  if (!res.ok) {
    console.error("Amadeus auth failed:", res.status, await res.text());
    return null;
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = {
    accessToken: data.access_token,
    expiresAt: now + data.expires_in * 1000,
  };
  return data.access_token;
}

// --- Price Analysis types ---
export interface PriceQuartiles {
  currency: string;
  min: number;
  q25: number; // FIRST
  median: number; // MEDIUM
  q75: number; // THIRD
  max: number;
}

interface CachedAnalytics {
  data: PriceQuartiles | null;
  fetchedAt: number;
}

// Per-process in-memory cache. 24h TTL — historical quartiles change on
// a monthly scale, so 24h is plenty and dramatically reduces API calls.
const ANALYTICS_CACHE = new Map<string, CachedAnalytics>();
const ANALYTICS_TTL = 24 * 60 * 60 * 1000;

function cacheKey(
  origin: string,
  destination: string,
  departureDate: string,
  currency: string
): string {
  return `${origin}|${destination}|${departureDate}|${currency}`.toUpperCase();
}

/**
 * Fetch Amadeus historical price quartiles for a route+date. Returns null
 * when credentials are missing, when Amadeus has no data for this route,
 * or on API error — callers should treat null as "no comparison available"
 * and render the live price as-is without a deal badge.
 */
export async function fetchPriceAnalysis(
  origin: string,
  destination: string,
  departureDate: string,
  currency: string = "EUR"
): Promise<PriceQuartiles | null> {
  const key = cacheKey(origin, destination, departureDate, currency);
  const cached = ANALYTICS_CACHE.get(key);
  if (cached && Date.now() - cached.fetchedAt < ANALYTICS_TTL) {
    return cached.data;
  }

  const token = await getAccessToken();
  if (!token) return null;

  const url = new URL(`${AMADEUS_BASE_URL}/v1/analytics/itinerary-price-metrics`);
  url.searchParams.set("originIataCode", origin.toUpperCase());
  url.searchParams.set("destinationIataCode", destination.toUpperCase());
  url.searchParams.set("departureDate", departureDate);
  url.searchParams.set("currencyCode", currency.toUpperCase());

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    // 404 = no historical data for this route. Cache the null so we don't
    // hammer the endpoint for niche destinations that will never have data.
    ANALYTICS_CACHE.set(key, { data: null, fetchedAt: Date.now() });
    return null;
  }

  const json = (await res.json()) as {
    data?: Array<{
      priceMetrics?: Array<{ amount: string; quartileRanking: string }>;
      currencyCode?: string;
    }>;
  };

  const entry = json.data?.[0];
  if (!entry?.priceMetrics?.length) {
    ANALYTICS_CACHE.set(key, { data: null, fetchedAt: Date.now() });
    return null;
  }

  const byRank = new Map<string, number>(
    entry.priceMetrics.map((m) => [m.quartileRanking, parseFloat(m.amount)])
  );

  const quartiles: PriceQuartiles = {
    currency: entry.currencyCode ?? currency.toUpperCase(),
    min: byRank.get("MINIMUM") ?? 0,
    q25: byRank.get("FIRST") ?? 0,
    median: byRank.get("MEDIUM") ?? 0,
    q75: byRank.get("THIRD") ?? 0,
    max: byRank.get("MAXIMUM") ?? 0,
  };

  ANALYTICS_CACHE.set(key, { data: quartiles, fetchedAt: Date.now() });
  return quartiles;
}

// ── Flight Offers Search ──────────────────────────────────────────────
// Amadeus Self-Service offers broader inventory than Duffel for "look but
// don't book" pricing. Used as the primary live-price source on the deals
// page. Self-Service tier prices are not always bookable end-to-end — for
// real bookings (v3+) the app falls back to Duffel or upgrades to Amadeus
// Production. Docs: https://developers.amadeus.com/self-service/category/flights/api-doc/flight-offers-search
//
// Coverage caveats (vs Duffel): Amadeus has stronger GDS coverage (legacy
// carriers, transatlantic, Asia-Pacific) but weaker LCC/ULCC content.
// For Phase 2 testing with kite destinations this is the right trade.

export interface AmadeusOfferResult {
  amount: string;
  currency: string;
  offerId: string;
  outboundStops: number;
  returnStops?: number;
  outboundDurationMin?: number;
  outboundDepartTime?: string;
  carrier?: string;
  carrierIata?: string;
  lastTicketingDate: string | null;
}

interface CachedAmadeusOffer {
  result: AmadeusOfferResult | null;
  fetchedAt: number;
}

const OFFERS_CACHE = new Map<string, CachedAmadeusOffer>();
const OFFERS_TTL = 10 * 60 * 1000; // 10 min, matches Duffel cache

function offersCacheKey(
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

function parseISODurationToMinutes(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  if (!m) return undefined;
  const hours = m[1] ? Number(m[1]) : 0;
  const minutes = m[2] ? Number(m[2]) : 0;
  return hours * 60 + minutes;
}

interface AmadeusFlightOffer {
  id: string;
  lastTicketingDate?: string;
  price: { total: string; currency: string };
  itineraries: Array<{
    duration?: string;
    segments: Array<{
      departure: { iataCode: string; at: string };
      arrival: { iataCode: string; at: string };
      carrierCode: string;
      operating?: { carrierCode?: string };
    }>;
  }>;
  validatingAirlineCodes?: string[];
}

interface AmadeusFlightOffersResponse {
  data?: AmadeusFlightOffer[];
  dictionaries?: { carriers?: Record<string, string> };
}

/**
 * Fetch the cheapest Amadeus flight offer for a route, capped at one
 * connection per slice (so no 3-stop nightmares). Returns null when:
 *   - credentials missing
 *   - Amadeus API errors
 *   - no offers available within the 1-stop constraint
 *
 * Callers should treat null as "Amadeus has nothing for this route" and
 * fall back to Duffel or display "—".
 */
export async function fetchAmadeusCheapestOffer(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string
): Promise<AmadeusOfferResult | null> {
  const key = offersCacheKey(origin, destination, depart, returnDate, adults, currency);
  const now = Date.now();
  const cached = OFFERS_CACHE.get(key);
  if (cached && now - cached.fetchedAt < OFFERS_TTL) {
    return cached.result;
  }

  const token = await getAccessToken();
  if (!token) return null;

  const url = new URL(`${AMADEUS_BASE_URL}/v2/shopping/flight-offers`);
  url.searchParams.set("originLocationCode", origin.toUpperCase());
  url.searchParams.set("destinationLocationCode", destination.toUpperCase());
  url.searchParams.set("departureDate", depart);
  if (returnDate) url.searchParams.set("returnDate", returnDate);
  url.searchParams.set("adults", String(adults));
  url.searchParams.set("currencyCode", currency.toUpperCase());
  // Cap response size — we only need the cheapest few. Higher max raises
  // latency and quota burn without changing the answer.
  url.searchParams.set("max", "20");

  const start = Date.now();
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  const latencyMs = Date.now() - start;

  if (!res.ok) {
    // 400/404 here typically means no offers for this route+date combo
    // (impossible date, route doesn't exist). Cache null so retries don't
    // hammer the endpoint for niche routes.
    console.log(
      `[amadeus] offers_error status=${res.status} origin=${origin} dest=${destination} depart=${depart} latency_ms=${latencyMs}`
    );
    OFFERS_CACHE.set(key, { result: null, fetchedAt: now });
    return null;
  }

  const json = (await res.json()) as AmadeusFlightOffersResponse;
  const offers = json.data ?? [];

  // Filter to ≤1 stop per slice (matches the Duffel max_connections=1 fix).
  // Amadeus doesn't expose this as a request param — it's a post-filter.
  const sane = offers.filter((o) =>
    o.itineraries.every((it) => it.segments.length <= 2)
  );

  if (sane.length === 0) {
    console.log(
      `[amadeus] offers_empty_after_filter origin=${origin} dest=${destination} depart=${depart} raw=${offers.length} latency_ms=${latencyMs}`
    );
    OFFERS_CACHE.set(key, { result: null, fetchedAt: now });
    return null;
  }

  // Cheapest by total price, parsed for numeric ordering.
  sane.sort((a, b) => parseFloat(a.price.total) - parseFloat(b.price.total));
  const cheapest = sane[0];

  const outbound = cheapest.itineraries[0];
  const outboundSegments = outbound?.segments ?? [];
  const outboundStops = outboundSegments.length > 0 ? outboundSegments.length - 1 : 0;
  // Return itinerary stops for round-trips (itineraries[1]). Amadeus returns
  // one itinerary per direction; undefined for one-ways.
  const returnSegments = cheapest.itineraries[1]?.segments ?? [];
  const returnStops =
    returnDate && returnSegments.length > 0 ? returnSegments.length - 1 : undefined;
  const carrierIata =
    outboundSegments[0]?.carrierCode ?? cheapest.validatingAirlineCodes?.[0];
  const carrier = carrierIata
    ? json.dictionaries?.carriers?.[carrierIata] ?? carrierIata
    : undefined;

  const result: AmadeusOfferResult = {
    amount: cheapest.price.total,
    currency: cheapest.price.currency,
    offerId: cheapest.id,
    outboundStops,
    returnStops,
    outboundDurationMin: parseISODurationToMinutes(outbound?.duration),
    outboundDepartTime: outboundSegments[0]?.departure.at,
    carrier,
    carrierIata,
    lastTicketingDate: cheapest.lastTicketingDate ?? null,
  };

  console.log(
    `[amadeus] offers_ok origin=${origin} dest=${destination} depart=${depart} amount=${result.amount} ${result.currency} stops=${outboundStops} latency_ms=${latencyMs}`
  );

  OFFERS_CACHE.set(key, { result, fetchedAt: now });
  return result;
}
