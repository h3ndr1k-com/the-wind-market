import type { FlightPrice, KiteSpot } from "@/types";
import {
  cheapestDealPrice,
  destinationHasNoBookableFlight,
} from "@/lib/cheapest-deal-price";
import {
  passesFlightResultFilters,
  type FlightResultFilters,
} from "@/lib/flight-result-filter";

/**
 * Decides whether one /deals destination survives the flight filters
 * (max price, max flight duration).
 *
 * A destination only counts as "resolved without a fare" when a provider
 * CONFIRMED there is none (`confirmedNoFareKeys`: batch noFlight + live
 * no-fare / unreliable verdicts). A `null` in `cardPrices` alone is not a
 * verdict: the cache-only batch writes `null` for every cache miss, and the
 * cron only warms the uncapped tier, so with Max Stops set (non-stop, 1 stop)
 * every route is a miss. Treating that `null` as "no fare" hid every card
 * as soon as a price or duration filter was combined with a stops cap.
 */
export function dealRowPassesFlightFilters(opts: {
  origin: string;
  primaryAirport: string;
  spots: readonly KiteSpot[];
  depart: string;
  returnDate?: string | null;
  maxStops?: number | null;
  cardPrices: Map<string, FlightPrice | null>;
  confirmedNoFareKeys: ReadonlySet<string>;
  filters: FlightResultFilters;
}): boolean {
  const hit = cheapestDealPrice({
    origin: opts.origin,
    primaryAirport: opts.primaryAirport,
    spots: opts.spots,
    depart: opts.depart,
    returnDate: opts.returnDate,
    maxStops: opts.maxStops,
    cardPrices: opts.cardPrices,
  });
  const confirmedNoFare =
    hit.price == null &&
    destinationHasNoBookableFlight({
      origin: opts.origin,
      primaryAirport: opts.primaryAirport,
      spots: opts.spots,
      depart: opts.depart,
      returnDate: opts.returnDate,
      maxStops: opts.maxStops,
      noFlightKeys: opts.confirmedNoFareKeys,
    });
  const resolved = hit.price != null || confirmedNoFare;
  return passesFlightResultFilters(resolved, hit.price, opts.filters);
}
