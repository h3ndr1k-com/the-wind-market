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
  getMonthWindows,
  TRAVELPAYOUTS_CONFIGURED,
  type TpCurrent,
} from "@/lib/travelpayouts";
import { estimateRouteFareUsd } from "@/lib/price-estimate";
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
  outlier?: {
    reason: FareOutlierReason;
    rejectedUsd: number;
    referenceUsd: number | null;
  };
  // Labelled-estimate fare for an unreliable quote (market month fare, else model).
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
  tpMonthCheapestUsd: ((
    origin: string,
    dest: string,
    month: string,
    tripLenDays: number,
    maxStops: number | null,
  ) => Promise<number | null>) | null;
  baselineUsd: (origin: string, dest: string, oneWay: boolean) => number | null;
}

function defaultDeps(): FareQuoteDeps {
  return {
    duffel: fetchCheapestPrice,
    tpExact: TRAVELPAYOUTS_CONFIGURED ? getCurrentCached : null,
    tpMonthCheapestUsd: TRAVELPAYOUTS_CONFIGURED
      ? async (origin, dest, month, tripLenDays, maxStops) => {
          const windows = await getMonthWindows(origin, dest, month, tripLenDays, maxStops);
          return windows?.[0]?.value ?? null;
        }
      : null,
    baselineUsd: (origin, dest, oneWay) => estimateRouteFareUsd(origin, dest, { oneWay }),
  };
}

function tripLengthDays(depart: string, returnDate?: string): number | null {
  if (!returnDate) return null;
  const days = Math.round(
    (Date.parse(`${returnDate}T12:00:00Z`) - Date.parse(`${depart}T12:00:00Z`)) / 86_400_000,
  );
  return Number.isFinite(days) ? days : null;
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

  const baselineRaw = deps.baselineUsd(origin, destination, !r.returnDate);
  const baselineUsd = baselineRaw != null ? baselineRaw * r.adults : null;
  const tripLen = tripLengthDays(r.depart, r.returnDate);
  let marketUsd: number | null = null;
  if (!isCorroborated(chosen, candidates) && deps.tpMonthCheapestUsd && tripLen != null) {
    const perSeat = await deps
      .tpMonthCheapestUsd(origin, destination, r.depart.slice(0, 7), tripLen, r.maxStops)
      .catch(() => null);
    if (perSeat != null && Number.isFinite(perSeat) && perSeat > 0) {
      marketUsd = perSeat * r.adults;
    }
  }
  const verdict = assessSelectedFare(chosen, candidates, { baselineUsd, marketUsd });

  const log =
    `[fare] quote origin=${origin} dest=${destination} depart=${r.depart} return=${r.returnDate ?? "OW"}` +
    ` pax=${r.adults} live=${!!opts.forceLive}` +
    ` candidates=${summary.map((c) => `${c.source}:${c.totalUsd.toFixed(2)}/${c.stops ?? "?"}stops`).join(",")}` +
    ` chosen=${chosen.source}:${chosen.totalUsd.toFixed(2)} market=${marketUsd ?? "-"} baseline=${baselineUsd ?? "-"}` +
    ` outlier=${verdict ?? "none"}`;
  console.log(log);

  if (verdict) {
    const referenceUsd = verdict === "above_market" ? marketUsd : baselineUsd;
    return {
      price: null,
      reason: "unreliable_quote",
      cachedAt: nowIso,
      stale: false,
      candidates: summary,
      outlier: { reason: verdict, rejectedUsd: chosen.totalUsd, referenceUsd },
      estimateUsd: marketUsd != null ? Math.round(marketUsd) : baselineUsd,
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
    },
    reason: fromDuffel ? duffel?.reason : undefined,
    cachedAt: fromDuffel && duffel ? duffel.cachedAt : nowIso,
    stale: fromDuffel && duffel ? duffel.stale : false,
    candidates: summary,
  };
}
