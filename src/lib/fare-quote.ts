// SERVER-ONLY. The one quote path behind both the deals card
// (/api/flights/price, warm cron) and Check flight (/api/flights/price?live=1).
//
// Candidates, all USD totals for the party on the exact requested dates:
//   - Duffel: bookable offers with at most DUFFEL_MAX_CONNECTIONS per leg,
//     including the two-one-way split when no usable round trip exists.
//   - Travelpayouts: cached cheapest fare for the same dates, any stop count.
// selectCheapestFare picks the cheapest; assessSelectedFare rejects an outlier
// that no second provider corroborates.

import type { FlightPrice } from "@/types";
import {
  buildSkyscannerUrl,
  fetchCheapestPrice,
  type FetchPriceOptions,
} from "@/lib/flight-api";
import {
  getCurrentCached,
  TRAVELPAYOUTS_CONFIGURED,
  type TpCurrent,
} from "@/lib/travelpayouts";
import { resolveRouteTypical, type RouteTypicalResult } from "@/lib/route-typical";
import {
  assessSelectedFare,
  FARE_BASIS,
  isCorroborated,
  selectCheapestFare,
  type FareCandidate,
  type FareOutlierReason,
  type FareSource,
} from "@/lib/fare-selection";
import { worstStops } from "@/lib/flight-stops";

export interface FareRoute {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string;
  adults: number;
  maxStops: number | null;
}

export interface FareQuote {
  price: FlightPrice | null;
  // "no_results": no provider has a bookable fare for these dates.
  // "unreliable_quote": the only fare found is an uncorroborated outlier.
  // Others pass through from flight-api (too_far_out, no_source, mock,
  // rate_limited, api_error).
  reason?: string;
  cachedAt: string;
  stale: boolean;
  candidates: Array<{ source: FareSource; totalUsd: number; stops: number | null }>;
  typical?: RouteTypicalResult;
  corroborated?: boolean;
  outlier?: {
    reason: FareOutlierReason;
    rejectedUsd: number;
    referenceUsd: number | null;
  };
  // Route-typical fare used to label an unreliable quote.
  estimateUsd?: number | null;
}

export interface FareQuoteDeps {
  duffel: typeof fetchCheapestPrice;
  tpExact: ((
    origin: string,
    dest: string,
    depart: string,
    returnDate?: string,
  ) => Promise<TpCurrent | null>) | null;
  routeTypical: (
    origin: string,
    dest: string,
    amountUsd: number,
    opts: { departDate: string; isRoundTrip: boolean },
  ) => Promise<RouteTypicalResult>;
}

function defaultDeps(): FareQuoteDeps {
  return {
    duffel: fetchCheapestPrice,
    tpExact: TRAVELPAYOUTS_CONFIGURED ? getCurrentCached : null,
    routeTypical: resolveRouteTypical,
  };
}

export function travelpayoutsCandidate(
  tp: TpCurrent,
  route: FareRoute,
): FareCandidate | null {
  if (!Number.isFinite(tp.value) || tp.value <= 0) return null;
  if (route.maxStops != null && tp.numConnections > route.maxStops) return null;
  // Travelpayouts prices one seat; Duffel totals cover the whole party.
  const totalUsd = tp.value * Math.max(1, route.adults);
  return {
    source: "travelpayouts",
    totalUsd,
    stops: tp.numConnections,
    price: {
      amount: totalUsd.toFixed(2),
      amountUsd: totalUsd,
      currency: "USD",
      isRoundTrip: !!route.returnDate,
      deepLinkUrl:
        tp.ticketLink ||
        buildSkyscannerUrl(
          route.origin,
          route.destination,
          route.depart,
          route.returnDate,
          route.maxStops === 0,
        ),
      flightOfferId: "",
      lastTicketingDate: null,
      outboundStops: tp.numConnections,
      ...(route.returnDate ? { returnStops: tp.numConnections } : {}),
    },
  };
}

export function duffelCandidate(price: FlightPrice): FareCandidate | null {
  if (price.isMock) return null;
  if (price.currency.toUpperCase() !== "USD") return null;
  const totalUsd = parseFloat(price.amount);
  if (!Number.isFinite(totalUsd) || totalUsd <= 0) return null;
  return {
    source: price.isSplit ? "duffel_split" : "duffel",
    totalUsd,
    stops: worstStops(price.outboundStops, price.returnStops),
    price,
  };
}

export async function quoteCheapestFare(
  route: FareRoute,
  opts: FetchPriceOptions = {},
  deps: FareQuoteDeps = defaultDeps(),
): Promise<FareQuote> {
  const origin = route.origin.toUpperCase();
  const destination = route.destination.toUpperCase();
  const r: FareRoute = { ...route, origin, destination, adults: Math.max(1, route.adults) };
  const nowIso = new Date().toISOString();

  const [duffelResult, tp] = await Promise.all([
    deps
      .duffel(origin, destination, r.depart, r.returnDate, r.adults, "USD", r.maxStops, opts)
      .then((value) => ({ ok: true as const, value }))
      .catch((error: unknown) => ({ ok: false as const, error })),
    deps.tpExact
      ? deps.tpExact(origin, destination, r.depart, r.returnDate).catch((err: unknown) => {
          console.warn(
            `[fare] tp_exact_failed origin=${origin} dest=${destination} msg=${err instanceof Error ? err.message : "unknown"}`,
          );
          return null;
        })
      : Promise.resolve(null),
  ]);

  const duffel = duffelResult.ok ? duffelResult.value : null;
  if (duffel?.reason === "too_far_out") {
    return { price: null, reason: "too_far_out", cachedAt: duffel.cachedAt, stale: false, candidates: [] };
  }

  const candidates: FareCandidate[] = [];
  const duffelPick = duffel?.price ? duffelCandidate(duffel.price) : null;
  if (duffelPick) candidates.push(duffelPick);
  const tpPick = tp ? travelpayoutsCandidate(tp, r) : null;
  if (tpPick) candidates.push(tpPick);
  const summary = candidates.map((c) => ({ source: c.source, totalUsd: c.totalUsd, stops: c.stops }));

  const chosen = selectCheapestFare(candidates);
  if (!chosen) {
    if (!duffelResult.ok) throw duffelResult.error;
    if (duffel?.price?.isMock) {
      return { ...duffel, candidates: summary };
    }
    const reason = duffel?.reason ?? "no_results";
    console.log(
      `[fare] quote origin=${origin} dest=${destination} depart=${r.depart} return=${r.returnDate ?? "OW"}` +
        ` pax=${r.adults} live=${!!opts.forceLive} candidates=none reason=${reason}`,
    );
    return {
      price: null,
      reason,
      cachedAt: duffel?.cachedAt ?? nowIso,
      stale: false,
      candidates: summary,
    };
  }

  const typical = await deps.routeTypical(origin, destination, chosen.totalUsd, {
    departDate: r.depart,
    isRoundTrip: !!r.returnDate,
  });
  // History medians and baselines are per one passenger; scale to the party.
  const typicalUsd =
    typical.median90d != null ? typical.median90d * Math.max(1, r.adults) : null;
  const corroborated = isCorroborated(chosen, candidates);
  const verdict = assessSelectedFare({
    totalUsd: chosen.totalUsd,
    typicalUsd,
    corroborated,
  });

  const log =
    `[fare] quote origin=${origin} dest=${destination} depart=${r.depart} return=${r.returnDate ?? "OW"}` +
    ` pax=${r.adults} live=${!!opts.forceLive}` +
    ` candidates=${summary.map((c) => `${c.source}:${c.totalUsd.toFixed(2)}/${c.stops ?? "?"}stops`).join(",")}` +
    ` chosen=${chosen.source}:${chosen.totalUsd.toFixed(2)} typical=${typicalUsd ?? "-"}` +
    ` outlier=${verdict ?? "none"}`;
  console.log(log);

  if (verdict) {
    return {
      price: null,
      reason: "unreliable_quote",
      cachedAt: nowIso,
      stale: false,
      candidates: summary,
      typical,
      corroborated,
      outlier: { reason: verdict, rejectedUsd: chosen.totalUsd, referenceUsd: typicalUsd },
      estimateUsd: typicalUsd != null ? Math.round(typicalUsd) : null,
    };
  }

  const fromDuffel = chosen.source !== "travelpayouts";
  return {
    price: {
      ...chosen.price,
      amount: chosen.totalUsd.toFixed(2),
      amountUsd: chosen.totalUsd,
      currency: "USD",
      fareBasis: FARE_BASIS,
      fareSource: chosen.source,
      fareCorroborated: corroborated,
      median90d: typical.median90d,
      sampleCount: typical.sampleCount,
      typicalSource: typical.typicalSource,
    },
    reason: fromDuffel ? duffel?.reason : undefined,
    cachedAt: fromDuffel && duffel ? duffel.cachedAt : nowIso,
    stale: fromDuffel && duffel ? duffel.stale : false,
    candidates: summary,
    typical,
    corroborated,
  };
}
