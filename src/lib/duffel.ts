import { consumeProviderCall } from "@/lib/provider-budget";
// src/lib/duffel.ts
// SERVER-ONLY: consumes DUFFEL_ACCESS_TOKEN. Never import from a client module.
//
// Layer-3 (and Layer-2 cache-miss fallback) live pricing rail. ONE exact,
// bookable offer for a single fixed-date itinerary — never a multi-destination
// fan-out. Uses Duffel's async-friendly flow: create the offer request with
// return_offers=false, then fetch the cheapest ≤1-connection offer by id. This
// keeps the create call fast and lets the offers GET do the sorting/filtering.
//
// This module is ADDITIVE — the legacy synchronous path in flight-api.ts
// (fetchCheapestPrice, return_offers=true) is untouched and still serves the
// existing /deals client + warm cron.
//
// Re-fetch the single offer right before payment: offers expire ~30 min and
// prices/availability are not guaranteed.

import { buildSkyscannerUrl } from "@/lib/affiliate-links";

const DUFFEL_BASE_URL = "https://api.duffel.com";
const DUFFEL_TOKEN = process.env.DUFFEL_ACCESS_TOKEN ?? "";
const DUFFEL_VERSION = process.env.DUFFEL_API_VERSION ?? "v2";

// Live tokens always honored; test tokens only outside production (mirrors
// flight-api.ts so sandbox fares never leak to real users).
const DUFFEL_IS_LIVE =
  !!DUFFEL_TOKEN &&
  (!DUFFEL_TOKEN.startsWith("duffel_test_") || process.env.NODE_ENV !== "production");

export const DUFFEL_CONFIGURED = DUFFEL_IS_LIVE;

// Per-supplier patience inside Duffel's aggregation; the overall HTTP client
// timeout must comfortably exceed it (Duffel async requests can run long).
const SUPPLIER_TIMEOUT_MS = 8000;
const HTTP_TIMEOUT_MS = 10_000;
// NOTE: hardcoded, no caller-supplied override — same "unset=capped" bug
// fixed in flight-api.ts's effectiveCap (getLiveOffer has no maxStops param
// at all today). Fix alongside scoring.ts's MAX_CONNECTIONS_GATE and
// pricing.ts's filter when /api/search is wired to a live UI.
const MAX_CONNECTIONS = 1;

export interface LiveOffer {
  value: number;          // total_amount as a number
  currency: string;       // total_currency
  numConnections: number; // worst slice's connections (0 = nonstop)
  deepLink: string;       // Skyscanner CTA (in-app Duffel booking is Layer 3 / v3)
  offerId: string;        // Duffel offer id — re-quote before payment
  expiresAt: string | null;
}

interface DuffelOffer {
  id: string;
  total_amount: string;
  total_currency: string;
  expires_at?: string;
  slices?: Array<{ segments?: Array<unknown> }>;
}

const headers = {
  "Content-Type": "application/json",
  Accept: "application/json",
  "Accept-Encoding": "gzip",
  Authorization: `Bearer ${DUFFEL_TOKEN}`,
  "Duffel-Version": DUFFEL_VERSION,
};

function connectionsOf(offer: DuffelOffer): number {
  let worst = 0;
  for (const slice of offer.slices ?? []) {
    const segs = slice.segments?.length ?? 1;
    worst = Math.max(worst, Math.max(0, segs - 1));
  }
  return worst;
}

/**
 * One live, bookable offer for a fixed-date itinerary. Returns null when Duffel
 * isn't live-configured, the request fails, or no offer meets the ≤1-connection
 * filter. Throws nothing the caller must catch beyond network — failures resolve
 * to null so the orchestrator can fall back cleanly.
 */
export async function getLiveOffer(
  origin: string,
  dest: string,
  departDate: string,
  returnDate?: string,
): Promise<LiveOffer | null> {
  if (!DUFFEL_IS_LIVE || !await consumeProviderCall("duffel")) return null;

  const slices = [{ origin: origin.toUpperCase(), destination: dest.toUpperCase(), departure_date: departDate }];
  if (returnDate) {
    slices.push({ origin: dest.toUpperCase(), destination: origin.toUpperCase(), departure_date: returnDate });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    // 1. Create the offer request (no inline offers; supplier_timeout bounds wait).
    const createRes = await fetch(
      `${DUFFEL_BASE_URL}/air/offer_requests?return_offers=false&supplier_timeout=${SUPPLIER_TIMEOUT_MS}`,
      {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          data: {
            slices,
            passengers: [{ type: "adult" }],
            cabin_class: "economy",
            currency: "USD",
          },
        }),
      },
    );
    if (!createRes.ok) {
      console.warn(`[duffel] offer_request ${createRes.status} ${origin}->${dest}`);
      return null;
    }
    const created = (await createRes.json()) as { data?: { id?: string } };
    const offerRequestId = created.data?.id;
    if (!offerRequestId) return null;

    // 2. Fetch the cheapest ≤1-connection offer for that request.
    const offersUrl = new URL(`${DUFFEL_BASE_URL}/air/offers`);
    offersUrl.searchParams.set("offer_request_id", offerRequestId);
    offersUrl.searchParams.set("sort", "total_amount");
    offersUrl.searchParams.set("max_connections", String(MAX_CONNECTIONS));
    offersUrl.searchParams.set("limit", "1");

    if (!await consumeProviderCall("duffel")) return null;
    const offersRes = await fetch(offersUrl.toString(), { headers, signal: controller.signal });
    if (!offersRes.ok) {
      console.warn(`[duffel] offers ${offersRes.status} ${origin}->${dest}`);
      return null;
    }
    const json = (await offersRes.json()) as { data?: DuffelOffer[] };
    const offer = json.data?.[0];
    if (!offer || !Number.isFinite(parseFloat(offer.total_amount))) return null;

    return {
      value: parseFloat(offer.total_amount),
      currency: offer.total_currency,
      numConnections: connectionsOf(offer),
      deepLink: buildSkyscannerUrl(origin, dest, departDate, returnDate),
      offerId: offer.id,
      expiresAt: offer.expires_at ?? null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[duffel] getLiveOffer_exception ${origin}->${dest}: ${msg}`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
