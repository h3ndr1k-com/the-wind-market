// SERVER-ONLY. Shared fallback for Check flight / spot-detail `live=1` when a
// fresh quote is unavailable (budget gate, thrown error, unconfigured
// provider). Prefers the same real fare sources deals cards already showed:
// exact L2 → same-month discovery L2 → Travelpayouts. Cached rows pass the
// same isUsableCachedFare guard the deals discovery read applies.

import type { FlightPrice } from "@/types";
import { buildSkyscannerUrl } from "@/lib/flight-api";
import {
  getCachedPrice,
  getDiscoveryPricesBatch,
  routeKey,
  setCachedPrice,
  type RouteKey,
} from "@/lib/flight-cache";
import {
  getCurrentCached,
  getMonthWindows,
  TRAVELPAYOUTS_CONFIGURED,
  type TpCurrent,
} from "@/lib/travelpayouts";
import { isCurrentFareBasis, isUsableCachedFare } from "@/lib/fare-selection";
import { resolveRouteTypical } from "@/lib/route-typical";

export interface LiveDegradeHit {
  price: FlightPrice;
  cachedAt: string;
  source: "l2" | "discovery" | "travelpayouts";
  /**
   * The fare was quoted for other dates in the same month (same route and
   * trip length), not the dates asked for. Surfaces must say so.
   */
  datesApproximate: boolean;
}

function tpToFlightPrice(
  tp: TpCurrent,
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  maxStops: number | null,
): FlightPrice {
  return {
    amount: tp.value.toFixed(2),
    amountUsd: tp.value,
    currency: "USD",
    isRoundTrip: !!returnDate,
    deepLinkUrl:
      tp.ticketLink ||
      buildSkyscannerUrl(origin, destination, depart, returnDate, maxStops === 0),
    flightOfferId: "",
    lastTicketingDate: null,
    outboundStops: tp.numConnections,
    returnStops: tp.numConnections,
  };
}

async function lookupTravelpayouts(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  maxStops: number | null,
): Promise<{ price: FlightPrice; depart: string; returnDate?: string } | null> {
  if (!TRAVELPAYOUTS_CONFIGURED) return null;
  let tpDepart = depart;
  let tpReturn = returnDate;
  let tp = await getCurrentCached(origin, destination, depart, returnDate);
  if (!tp && returnDate) {
    const tripLenDays = Math.round(
      (new Date(`${returnDate}T12:00:00Z`).getTime() -
        new Date(`${depart}T12:00:00Z`).getTime()) /
        86_400_000,
    );
    const monthWindows = await getMonthWindows(
      origin,
      destination,
      depart.slice(0, 7),
      tripLenDays,
      maxStops,
    );
    const window = monthWindows?.[0];
    if (window) {
      tpDepart = window.departDate;
      tpReturn = window.returnDate;
      tp = {
        value: window.value,
        currency: window.currency,
        numConnections: window.numConnections,
        ticketLink: window.ticketLink,
      };
    }
  }
  if (!tp) return null;
  return {
    price: tpToFlightPrice(tp, origin, destination, tpDepart, tpReturn, maxStops),
    depart: tpDepart,
    returnDate: tpReturn,
  };
}

/**
 * Best available non-live fare for a commitment surface. Returns null only
 * when neither cache nor Travelpayouts has a quote — caller then shows the
 * empty / Skyscanner state.
 */
export async function findLiveDegradedQuote(
  route: RouteKey,
): Promise<LiveDegradeHit | null> {
  const origin = route.origin.toUpperCase();
  const destination = route.destination.toUpperCase();
  const maxStops = route.maxStops ?? null;
  const keyInput: RouteKey = {
    origin,
    destination,
    depart: route.depart,
    returnDate: route.returnDate,
    adults: route.adults,
    maxStops,
  };

  const exact = await getCachedPrice(keyInput);
  if (exact && isCurrentFareBasis(exact)) {
    return {
      price: exact,
      cachedAt: exact.priceCheckedAt ?? new Date().toISOString(),
      source: "l2",
      datesApproximate: false,
    };
  }
  if (exact) {
    const typical = await resolveRouteTypical(
      origin,
      destination,
      parseFloat(exact.amount),
      { departDate: route.depart, isRoundTrip: !!route.returnDate },
    );
    if (isUsableCachedFare(exact, {
        typicalUsd: typical.median90d,
        adults: route.adults,
      })) {
      return {
        price: exact,
        cachedAt: exact.priceCheckedAt ?? new Date().toISOString(),
        source: "l2",
        datesApproximate: false,
      };
    }
  }

  const discovery = await getDiscoveryPricesBatch([keyInput]);
  const fuzzy = discovery.get(routeKey(keyInput));
  if (fuzzy?.price) {
    return {
      price: fuzzy.price,
      cachedAt: fuzzy.fetchedAt || fuzzy.price.priceCheckedAt || new Date().toISOString(),
      source: "discovery",
      datesApproximate: !fuzzy.exactDates,
    };
  }

  const tp = await lookupTravelpayouts(
    origin,
    destination,
    route.depart,
    route.returnDate,
    maxStops,
  );
  if (tp) {
    // Seed L2 so the next Check flight / deals refresh hits exact cache.
    setCachedPrice(
      {
        origin,
        destination,
        depart: tp.depart,
        returnDate: tp.returnDate,
        maxStops,
      },
      tp.price,
    ).catch(() => {});
    return {
      price: tp.price,
      cachedAt: new Date().toISOString(),
      source: "travelpayouts",
      // lookupTravelpayouts falls back to the month's cheapest window.
      datesApproximate:
        tp.depart !== route.depart ||
        (tp.returnDate ?? null) !== (route.returnDate ?? null),
    };
  }

  return null;
}

/** Discovery-path Travelpayouts lookup (same corpus as live degrade). */
export async function findTravelpayoutsQuote(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  maxStops: number | null,
): Promise<{ price: FlightPrice; depart: string; returnDate?: string } | null> {
  return lookupTravelpayouts(origin, destination, depart, returnDate, maxStops);
}
