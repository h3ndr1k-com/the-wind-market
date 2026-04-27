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
