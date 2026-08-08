// src/lib/city-airports.ts
// Lightweight city → IATA suggestions for profile "home base" autocomplete.
// Now backed by the full OurAirports-generated catalog via searchAirports —
// Quebec City, Winnipeg, and every other bookable origin resolve here.
//
// Kept as a thin adapter so existing ProfileIdentity imports keep working.

import { searchAirports, getAirportByIata } from "@/lib/airports";

export interface CityAirport {
  city: string;
  country: string;
  iata: string;
}

/** @deprecated Prefer searchAirports — kept for kite-cities merge of hub cities. */
export const CITY_AIRPORTS: CityAirport[] = [
  { city: "Montreal", country: "Canada", iata: "YUL" },
  { city: "Toronto", country: "Canada", iata: "YYZ" },
  { city: "Vancouver", country: "Canada", iata: "YVR" },
  { city: "Ottawa", country: "Canada", iata: "YOW" },
  { city: "Calgary", country: "Canada", iata: "YYC" },
  { city: "Quebec City", country: "Canada", iata: "YQB" },
  { city: "Winnipeg", country: "Canada", iata: "YWG" },
  { city: "New York", country: "USA", iata: "JFK" },
  { city: "Los Angeles", country: "USA", iata: "LAX" },
  { city: "San Francisco", country: "USA", iata: "SFO" },
  { city: "Miami", country: "USA", iata: "MIA" },
  { city: "Chicago", country: "USA", iata: "ORD" },
  { city: "Boston", country: "USA", iata: "BOS" },
  { city: "Seattle", country: "USA", iata: "SEA" },
  { city: "Denver", country: "USA", iata: "DEN" },
  { city: "Austin", country: "USA", iata: "AUS" },
  { city: "Houston", country: "USA", iata: "HOU" },
  { city: "Dallas", country: "USA", iata: "DFW" },
  { city: "Washington", country: "USA", iata: "DCA" },
  { city: "Mexico City", country: "Mexico", iata: "MEX" },
  { city: "Cancun", country: "Mexico", iata: "CUN" },
  { city: "Amsterdam", country: "Netherlands", iata: "AMS" },
  { city: "London", country: "UK", iata: "LHR" },
  { city: "Paris", country: "France", iata: "CDG" },
  { city: "Marseille", country: "France", iata: "MRS" },
  { city: "Berlin", country: "Germany", iata: "BER" },
  { city: "Frankfurt", country: "Germany", iata: "FRA" },
  { city: "Munich", country: "Germany", iata: "MUC" },
  { city: "Madrid", country: "Spain", iata: "MAD" },
  { city: "Barcelona", country: "Spain", iata: "BCN" },
  { city: "Lisbon", country: "Portugal", iata: "LIS" },
  { city: "Rome", country: "Italy", iata: "FCO" },
  { city: "Milan", country: "Italy", iata: "MXP" },
  { city: "Zurich", country: "Switzerland", iata: "ZRH" },
  { city: "Vienna", country: "Austria", iata: "VIE" },
  { city: "Copenhagen", country: "Denmark", iata: "CPH" },
  { city: "Stockholm", country: "Sweden", iata: "ARN" },
  { city: "Oslo", country: "Norway", iata: "OSL" },
  { city: "Helsinki", country: "Finland", iata: "HEL" },
  { city: "Dublin", country: "Ireland", iata: "DUB" },
  { city: "Brussels", country: "Belgium", iata: "BRU" },
  { city: "Warsaw", country: "Poland", iata: "WAW" },
  { city: "Prague", country: "Czech Republic", iata: "PRG" },
  { city: "Athens", country: "Greece", iata: "ATH" },
  { city: "Istanbul", country: "Turkey", iata: "IST" },
  { city: "Reykjavik", country: "Iceland", iata: "KEF" },
  { city: "Dubai", country: "UAE", iata: "DXB" },
  { city: "Doha", country: "Qatar", iata: "DOH" },
  { city: "Tel Aviv", country: "Israel", iata: "TLV" },
  { city: "Johannesburg", country: "South Africa", iata: "JNB" },
  { city: "Cape Town", country: "South Africa", iata: "CPT" },
  { city: "Cairo", country: "Egypt", iata: "CAI" },
  { city: "Casablanca", country: "Morocco", iata: "CMN" },
  { city: "Marrakech", country: "Morocco", iata: "RAK" },
  { city: "Singapore", country: "Singapore", iata: "SIN" },
  { city: "Hong Kong", country: "Hong Kong", iata: "HKG" },
  { city: "Tokyo", country: "Japan", iata: "NRT" },
  { city: "Bangkok", country: "Thailand", iata: "BKK" },
  { city: "Sydney", country: "Australia", iata: "SYD" },
  { city: "Melbourne", country: "Australia", iata: "MEL" },
  { city: "Auckland", country: "New Zealand", iata: "AKL" },
  { city: "Rio de Janeiro", country: "Brazil", iata: "GIG" },
  { city: "Sao Paulo", country: "Brazil", iata: "GRU" },
  { city: "Fortaleza", country: "Brazil", iata: "FOR" },
  { city: "Buenos Aires", country: "Argentina", iata: "EZE" },
  { city: "Santiago", country: "Chile", iata: "SCL" },
  { city: "Lima", country: "Peru", iata: "LIM" },
];

/** Case-insensitive airport search backed by the full catalog. */
export function suggestAirports(query: string, limit = 5): CityAirport[] {
  const q = query.trim();
  if (q.length < 2) return [];
  return searchAirports(q, limit).map((a) => ({
    city: a.city,
    country: a.country,
    iata: a.iata,
  }));
}

/** True when the IATA is a known bookable airport in the catalog. */
export function isKnownAirport(iata: string | null | undefined): boolean {
  return !!getAirportByIata(iata);
}
