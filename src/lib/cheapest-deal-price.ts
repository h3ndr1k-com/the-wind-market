import type { FlightPrice, KiteSpot } from "@/types";
import { clientRouteKey } from "@/lib/route-key";
import {
  pickCheapestAirportPrice,
  pricingAirportsForDestination,
} from "@/lib/spot-airports";

export interface DealPriceLookup {
  /** Cheapest usable FlightPrice among primary+alts, or null/undefined. */
  price: FlightPrice | null | undefined;
  /** Airport IATA the price is for (primary when no quote yet). */
  airport: string;
  /** routeKey for the winning (or primary) airport. */
  key: string;
  /** All airports considered. */
  airports: string[];
}

/**
 * Resolve the cheapest batch/card price across a destination's nearest airport
 * plus altAirports. Preserves injected-price semantics:
 *   undefined → still waiting on batch for every airport
 *   null → batch settled with no usable fare on any airport
 *   FlightPrice → cheapest usable fare
 */
export function cheapestDealPrice(opts: {
  origin: string;
  primaryAirport: string;
  spots: readonly KiteSpot[];
  depart: string;
  returnDate?: string | null;
  maxStops?: number | null;
  cardPrices: Map<string, FlightPrice | null>;
  /** When true, treat missing keys as null (batch settled). */
  settled?: boolean;
}): DealPriceLookup {
  const airports = pricingAirportsForDestination(
    opts.primaryAirport,
    opts.spots,
  );
  const byAirport = new Map<string, FlightPrice | null | undefined>();
  let anyMissing = false;
  for (const destination of airports) {
    const key = clientRouteKey({
      origin: opts.origin,
      destination,
      depart: opts.depart,
      returnDate: opts.returnDate,
      maxStops: opts.maxStops,
    });
    if (!opts.cardPrices.has(key)) {
      anyMissing = true;
      byAirport.set(destination, undefined);
    } else {
      byAirport.set(destination, opts.cardPrices.get(key) ?? null);
    }
  }

  const best = pickCheapestAirportPrice(
    byAirport as Map<string, FlightPrice | null | undefined>,
  );
  const primaryKey = clientRouteKey({
    origin: opts.origin,
    destination: airports[0] ?? opts.primaryAirport,
    depart: opts.depart,
    returnDate: opts.returnDate,
    maxStops: opts.maxStops,
  });

  if (best) {
    return {
      price: best.price,
      airport: best.airport,
      key: clientRouteKey({
        origin: opts.origin,
        destination: best.airport,
        depart: opts.depart,
        returnDate: opts.returnDate,
        maxStops: opts.maxStops,
      }),
      airports,
    };
  }

  if (opts.settled || !anyMissing) {
    return {
      price: null,
      airport: airports[0] ?? opts.primaryAirport,
      key: primaryKey,
      airports,
    };
  }

  return {
    price: undefined,
    airport: airports[0] ?? opts.primaryAirport,
    key: primaryKey,
    airports,
  };
}

/**
 * True when every airport we would price for this destination has a confirmed
 * "no bookable flight" verdict. A destination with even one unpriced airport
 * stays visible until that quote lands.
 */
export function destinationHasNoBookableFlight(opts: {
  origin: string;
  primaryAirport: string;
  spots: readonly KiteSpot[];
  depart: string;
  returnDate?: string | null;
  maxStops?: number | null;
  noFlightKeys: ReadonlySet<string>;
}): boolean {
  const airports = pricingAirportsForDestination(opts.primaryAirport, opts.spots);
  if (airports.length === 0) return false;
  return airports.every((destination) =>
    opts.noFlightKeys.has(
      clientRouteKey({
        origin: opts.origin,
        destination,
        depart: opts.depart,
        returnDate: opts.returnDate,
        maxStops: opts.maxStops,
      }),
    ),
  );
}
