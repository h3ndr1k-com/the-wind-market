// Regional → commercial hub mapping for airports Duffel can't quote.
//
// A handful of kite destinations sit near regional airports that Duffel has
// no live inventory for (api_error / no_results). Without a fallback, those
// destinations get the two-tier sort demotion in /deals, which is correct
// but loses real, bookable trips a hub-and-drive itinerary would surface.
//
// `representativeAirport()` in destinations.ts consults this map and returns
// the hub when present. The destination card then prices, books, and
// displays via the hub — which matches how a kite traveller actually flies
// to these spots (e.g., HRG + drive to Marsa Alam).
//
// To add an entry: confirm the regional IATA consistently returns
// api_error / no_results from major origins (YUL, AMS, JFK) on Duffel for
// typical kite-trip depart dates (today+30 → today+60). Then pick the
// nearest commercial hub a leisure traveller would actually fly into.
// Drive distance up to ~4h is reasonable for a 7-day trip.
export const REGIONAL_AIRPORT_HUBS: Record<string, string> = {
  RMF: "HRG", // Marsa Alam → Hurghada (Egypt Red Sea coast, ~200km / 3h drive)
  MYD: "MBA", // Malindi → Mombasa (Kenya coast, ~120km / 2h drive)
  PHH: "SGN", // Phan Thiet → Ho Chi Minh City (Vietnam, ~200km / 4h drive)
  HFA: "TLV", // Haifa → Tel Aviv Ben Gurion (no intl service at HFA, ~1.5h drive)
  TSA: "TPE", // Taipei Songshan → Taoyuan (international long-haul hub)
};

export function commercialHubFor(iata: string): string {
  if (!iata) return iata;
  return REGIONAL_AIRPORT_HUBS[iata.toUpperCase()] ?? iata.toUpperCase();
}
