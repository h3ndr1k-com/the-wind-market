// src/lib/pricing.ts
// SERVER-ONLY. Layer-2 pricing orchestrator for the deal engine. Given the
// narrowed candidate set (≤N) and the user's FIXED dates, assemble for each
// candidate: a real CURRENT price + a TYPICAL baseline + a deal flag. Reads the
// short-TTL caches first; on miss falls back to Travelpayouts (cached, free);
// on Travelpayouts miss falls back to ONE live Duffel lookup. Only cache-miss
// candidates ever reach Duffel, so the 120-req/60s live limit is never near.
//
// Distance is NOT an input here for ranking — it's a Layer-1 internal signal.
// currentValue is always a real provider price or null (priceUnavailable).
// When null, estimateUsd carries a clearly-separated distance-calibrated
// modeled fare (see price-estimate.ts) so cards can render "≈ $X" instead of
// a blank; it never enters caches, history, or deal detection.

import type { Candidate, OriginRef } from "@/lib/scoring";
import { MAX_CONNECTIONS_GATE } from "@/lib/scoring";
import { getBaseline as cacheGetBaseline, setBaseline } from "@/lib/route-baselines-cache";
import {
  getCurrentPrice as cacheGetCurrent,
  setCurrentPrice,
  type PriceSource,
} from "@/lib/flight-prices-cache";
import { getBaseline as tpGetBaseline, getCurrentCached } from "@/lib/travelpayouts";
import { getLiveOffer } from "@/lib/duffel";
import { estimateRouteFareUsd } from "@/lib/price-estimate";

// Deal flagged when current sits at least this far below typical. Env-tunable.
export const DEAL_THRESHOLD_PCT: number = (() => {
  const env = parseInt(process.env.DEAL_THRESHOLD ?? "", 10);
  return Number.isFinite(env) && env > 0 && env < 100 ? env : 25;
})();

// Cap simultaneous cache-miss fetches so a cold search doesn't open ~25 sockets
// to Travelpayouts/Duffel at once.
const PRICING_CONCURRENCY = 6;

export interface PricedResult {
  spotId: string;
  destIata: string;
  kiteableDaysPct: number;
  // Pricing (user-facing). currentValue null ⇒ priceUnavailable.
  currentValue: number | null;
  baselineValue: number | null;
  currency: string;
  dealPct: number | null;     // null when undeterminable or current > typical
  isDeal: boolean;
  source: PriceSource | null;
  deepLink: string | null;
  numConnections: number | null;
  priceUnavailable: boolean;
  // Modeled fallback fare (USD) when priceUnavailable — see RoutePrice.estimateUsd.
  estimateUsd: number | null;
}

export function computeDeal(
  typical: number | null,
  current: number | null,
): { dealPct: number | null; isDeal: boolean } {
  // A single current price conveys no deal; need typical vs current. Never
  // invent a discount: missing typical or current-above-typical ⇒ no badge.
  if (typical == null || current == null || typical <= 0) return { dealPct: null, isDeal: false };
  if (current > typical) return { dealPct: null, isDeal: false };
  const pct = Math.round(((typical - current) / typical) * 100);
  return { dealPct: pct, isDeal: pct >= DEAL_THRESHOLD_PCT };
}

async function resolveCurrent(
  origin: string,
  dest: string,
  departDate: string,
  returnDate: string | undefined,
  currentPriceMaxAgeMs?: number,
): Promise<{ value: number; currency: string; source: PriceSource; numConnections: number | null; deepLink: string | null } | null> {
  // 1. short-TTL cache
  const cached = await cacheGetCurrent(
    { origin, dest, departDate, returnDate },
    currentPriceMaxAgeMs,
  );
  if (cached) {
    return {
      value: cached.currentValue,
      currency: cached.currency,
      source: cached.source,
      numConnections: cached.numConnections,
      deepLink: cached.deepLink,
    };
  }
  // 2. Travelpayouts cached quote
  const tp = await getCurrentCached(origin, dest, departDate, returnDate);
  if (tp) {
    await setCurrentPrice(
      { origin, dest, departDate, returnDate },
      { currentValue: tp.value, currency: tp.currency, source: "travelpayouts", numConnections: tp.numConnections, deepLink: tp.ticketLink },
    );
    return { value: tp.value, currency: tp.currency, source: "travelpayouts", numConnections: tp.numConnections, deepLink: tp.ticketLink };
  }
  // 3. live Duffel (only reached on a Travelpayouts miss)
  const live = await getLiveOffer(origin, dest, departDate, returnDate);
  if (live) {
    await setCurrentPrice(
      { origin, dest, departDate, returnDate },
      { currentValue: live.value, currency: live.currency, source: "duffel", numConnections: live.numConnections, deepLink: live.deepLink },
    );
    return { value: live.value, currency: live.currency, source: "duffel", numConnections: live.numConnections, deepLink: live.deepLink };
  }
  return null;
}

async function resolveBaseline(
  origin: string,
  dest: string,
  month: string,
): Promise<{ typical: number; currency: string } | null> {
  const cached = await cacheGetBaseline({ origin, dest, month });
  if (cached) return { typical: cached.typicalValue, currency: cached.currency };
  const tp = await tpGetBaseline(origin, dest, month);
  if (tp) {
    await setBaseline({ origin, dest, month }, { typicalValue: tp.typicalValue, cheapestSeen: tp.cheapestSeen, currency: tp.currency });
    return { typical: tp.typicalValue, currency: tp.currency };
  }
  return null;
}

// Route-level price (no spot context). The shared core behind priceRoutes
// and priceCandidates.
export interface RoutePrice {
  destIata: string;
  currentValue: number | null;   // null ⇒ priceUnavailable
  baselineValue: number | null;
  currency: string;
  dealPct: number | null;        // null when undeterminable or current > typical
  isDeal: boolean;
  source: PriceSource | null;
  deepLink: string | null;
  numConnections: number | null;
  priceUnavailable: boolean;
  // Distance-calibrated modeled fare (USD), set ONLY when every real provider
  // missed (priceUnavailable stays true — this is not a quote). Lets a card
  // render "≈ $X" beside the Skyscanner CTA instead of a blank. Never cached
  // in flight tables, never logged to history, never feeds deal detection.
  estimateUsd: number | null;
}

export async function priceRouteCore(
  originIata: string,
  destIata: string,
  departDate: string,
  returnDate: string | undefined,
  month: string,
  currentPriceMaxAgeMs?: number,
): Promise<RoutePrice> {
  const [current, baseline] = await Promise.all([
    resolveCurrent(originIata, destIata, departDate, returnDate, currentPriceMaxAgeMs),
    resolveBaseline(originIata, destIata, month),
  ]);

  const typical = baseline?.typical ?? null;
  const currentValue = current?.value ?? null;
  // Only compare like-for-like currencies. Duffel can return a non-USD fare
  // despite the USD request; comparing it to a USD baseline would invent a
  // bogus discount. Mismatch ⇒ show the real price, no deal math.
  const sameCurrency =
    !current || !baseline || current.currency.toUpperCase() === baseline.currency.toUpperCase();
  const { dealPct, isDeal } = computeDeal(sameCurrency ? typical : null, currentValue);

  return {
    destIata,
    currentValue,
    baselineValue: typical,
    currency: current?.currency ?? baseline?.currency ?? "USD",
    dealPct,
    isDeal,
    source: current?.source ?? null,
    deepLink: current?.deepLink ?? null,
    numConnections: current?.numConnections ?? null,
    priceUnavailable: currentValue == null,
    // Final rung: every provider missed → modeled fare so the card is never
    // blank. Round-trip calibration; scaled for one-way requests.
    estimateUsd:
      currentValue == null
        ? estimateRouteFareUsd(originIata, destIata, { oneWay: !returnDate })
        : null,
  };
}

/** Price one route (cache → Travelpayouts → Duffel) for fixed dates. */
export async function priceRoute(
  originIata: string,
  destIata: string,
  departDate: string,
  returnDate?: string,
): Promise<RoutePrice> {
  return priceRouteCore(originIata, destIata, departDate, returnDate, departDate.slice(0, 7));
}

/**
 * Price a set of (unique) destination airports from one origin for fixed dates,
 * bounded concurrency. Returns a Map keyed by dest IATA. Unlike priceCandidates
 * this does NOT drop >1-connection routes — a spot the user explicitly chose
 * still shows its real (possibly multi-stop) price rather than vanishing.
 */
export async function priceRoutes(
  originIata: string,
  dests: string[],
  departDate: string,
  returnDate?: string,
  options?: { currentPriceMaxAgeMs?: number },
): Promise<Map<string, RoutePrice>> {
  const month = departDate.slice(0, 7);
  const unique = [...new Set(dests.map((d) => d.toUpperCase()))];
  const out = new Map<string, RoutePrice>();

  let next = 0;
  async function worker() {
    while (next < unique.length) {
      const dest = unique[next++];
      out.set(
        dest,
        await priceRouteCore(
          originIata,
          dest,
          departDate,
          returnDate,
          month,
          options?.currentPriceMaxAgeMs,
        ),
      );
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(PRICING_CONCURRENCY, unique.length) }, worker),
  );
  return out;
}

/**
 * Price the candidate set against fixed dates. Returns one PricedResult per
 * candidate, EXCEPT candidates whose real itinerary needs > MAX_CONNECTIONS_GATE
 * connections are dropped (the connection hard gate, applied once a real
 * itinerary is known). Order follows the input candidate order (ranking).
 */
export async function priceCandidates(
  candidates: Candidate[],
  origin: OriginRef,
  departDate: string,
  returnDate?: string,
): Promise<PricedResult[]> {
  const priced = await priceRoutes(
    origin.iata,
    candidates.map((c) => c.spot.nearestAirport),
    departDate,
    returnDate,
  );

  return candidates
    .map((c): PricedResult => {
      const r = priced.get(c.spot.nearestAirport.toUpperCase())!;
      return { ...r, spotId: c.spot.id, kiteableDaysPct: c.kiteableDaysPct };
    })
    // Connection hard gate — drop priced itineraries needing >1 connection.
    // A null numConnections (price unavailable) is kept and surfaced honestly.
    // NOTE: same "unset=capped" bug fixed in flight-api.ts's effectiveCap —
    // fix this alongside scoring.ts's MAX_CONNECTIONS_GATE when /api/search
    // is wired to a live UI.
    .filter((r) => r.numConnections == null || r.numConnections <= MAX_CONNECTIONS_GATE);
}
