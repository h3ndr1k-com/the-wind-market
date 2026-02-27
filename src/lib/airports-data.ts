import { Airport } from "@/types";

/**
 * Major departure airports worldwide for the departure airport autocomplete.
 * These are common origin airports for kite travelers.
 */
export const AIRPORTS: Airport[] = [
  // North America
  { iata: "JFK", name: "John F. Kennedy International", city: "New York", country: "USA", lat: 40.6413, lon: -73.7781 },
  { iata: "LAX", name: "Los Angeles International", city: "Los Angeles", country: "USA", lat: 33.9425, lon: -118.4081 },
  { iata: "ORD", name: "O'Hare International", city: "Chicago", country: "USA", lat: 41.9742, lon: -87.9073 },
  { iata: "SFO", name: "San Francisco International", city: "San Francisco", country: "USA", lat: 37.6213, lon: -122.379 },
  { iata: "MIA", name: "Miami International", city: "Miami", country: "USA", lat: 25.7959, lon: -80.287 },
  { iata: "ATL", name: "Hartsfield-Jackson Atlanta", city: "Atlanta", country: "USA", lat: 33.6407, lon: -84.4277 },
  { iata: "DFW", name: "Dallas/Fort Worth International", city: "Dallas", country: "USA", lat: 32.8998, lon: -97.0403 },
  { iata: "DEN", name: "Denver International", city: "Denver", country: "USA", lat: 39.8561, lon: -104.6737 },
  { iata: "SEA", name: "Seattle-Tacoma International", city: "Seattle", country: "USA", lat: 47.4502, lon: -122.3088 },
  { iata: "BOS", name: "Boston Logan International", city: "Boston", country: "USA", lat: 42.3656, lon: -71.0096 },
  { iata: "EWR", name: "Newark Liberty International", city: "Newark", country: "USA", lat: 40.6895, lon: -74.1745 },
  { iata: "IAD", name: "Washington Dulles International", city: "Washington D.C.", country: "USA", lat: 38.9531, lon: -77.4565 },
  { iata: "PDX", name: "Portland International", city: "Portland", country: "USA", lat: 45.5898, lon: -122.5951 },
  { iata: "SAN", name: "San Diego International", city: "San Diego", country: "USA", lat: 32.7336, lon: -117.1897 },
  { iata: "YYZ", name: "Toronto Pearson International", city: "Toronto", country: "Canada", lat: 43.6777, lon: -79.6248 },
  { iata: "YVR", name: "Vancouver International", city: "Vancouver", country: "Canada", lat: 49.1967, lon: -123.1815 },
  { iata: "MEX", name: "Mexico City International", city: "Mexico City", country: "Mexico", lat: 19.4363, lon: -99.0721 },
  { iata: "CUN", name: "Cancun International", city: "Cancun", country: "Mexico", lat: 21.0365, lon: -86.877 },

  // Europe
  { iata: "LHR", name: "London Heathrow", city: "London", country: "UK", lat: 51.47, lon: -0.4543 },
  { iata: "LGW", name: "London Gatwick", city: "London", country: "UK", lat: 51.1537, lon: -0.1821 },
  { iata: "CDG", name: "Paris Charles de Gaulle", city: "Paris", country: "France", lat: 49.0097, lon: 2.5479 },
  { iata: "AMS", name: "Amsterdam Schiphol", city: "Amsterdam", country: "Netherlands", lat: 52.3105, lon: 4.7683 },
  { iata: "FRA", name: "Frankfurt Airport", city: "Frankfurt", country: "Germany", lat: 50.0379, lon: 8.5622 },
  { iata: "MUC", name: "Munich Airport", city: "Munich", country: "Germany", lat: 48.3537, lon: 11.775 },
  { iata: "BER", name: "Berlin Brandenburg", city: "Berlin", country: "Germany", lat: 52.3667, lon: 13.5033 },
  { iata: "MAD", name: "Madrid-Barajas", city: "Madrid", country: "Spain", lat: 40.4983, lon: -3.5676 },
  { iata: "BCN", name: "Barcelona-El Prat", city: "Barcelona", country: "Spain", lat: 41.2971, lon: 2.0785 },
  { iata: "AGP", name: "Malaga-Costa del Sol", city: "Malaga", country: "Spain", lat: 36.675, lon: -4.499 },
  { iata: "FCO", name: "Rome Fiumicino", city: "Rome", country: "Italy", lat: 41.8003, lon: 12.2389 },
  { iata: "MXP", name: "Milan Malpensa", city: "Milan", country: "Italy", lat: 45.63, lon: 8.7231 },
  { iata: "ZRH", name: "Zurich Airport", city: "Zurich", country: "Switzerland", lat: 47.4647, lon: 8.5492 },
  { iata: "VIE", name: "Vienna International", city: "Vienna", country: "Austria", lat: 48.1103, lon: 16.5697 },
  { iata: "CPH", name: "Copenhagen Airport", city: "Copenhagen", country: "Denmark", lat: 55.618, lon: 12.656 },
  { iata: "OSL", name: "Oslo Gardermoen", city: "Oslo", country: "Norway", lat: 60.1939, lon: 11.1004 },
  { iata: "ARN", name: "Stockholm Arlanda", city: "Stockholm", country: "Sweden", lat: 59.6519, lon: 17.9186 },
  { iata: "HEL", name: "Helsinki-Vantaa", city: "Helsinki", country: "Finland", lat: 60.3172, lon: 24.9633 },
  { iata: "LIS", name: "Lisbon Humberto Delgado", city: "Lisbon", country: "Portugal", lat: 38.7813, lon: -9.1359 },
  { iata: "DUB", name: "Dublin Airport", city: "Dublin", country: "Ireland", lat: 53.4264, lon: -6.2499 },
  { iata: "ATH", name: "Athens International", city: "Athens", country: "Greece", lat: 37.9364, lon: 23.9475 },
  { iata: "IST", name: "Istanbul Airport", city: "Istanbul", country: "Turkey", lat: 41.2753, lon: 28.7519 },
  { iata: "WAW", name: "Warsaw Chopin", city: "Warsaw", country: "Poland", lat: 52.1657, lon: 20.9671 },
  { iata: "PRG", name: "Prague Vaclav Havel", city: "Prague", country: "Czech Republic", lat: 50.1008, lon: 14.26 },
  { iata: "BRU", name: "Brussels Airport", city: "Brussels", country: "Belgium", lat: 50.9014, lon: 4.4844 },

  // Middle East
  { iata: "DXB", name: "Dubai International", city: "Dubai", country: "UAE", lat: 25.2528, lon: 55.3644 },
  { iata: "DOH", name: "Hamad International", city: "Doha", country: "Qatar", lat: 25.2731, lon: 51.6081 },
  { iata: "AUH", name: "Abu Dhabi International", city: "Abu Dhabi", country: "UAE", lat: 24.4431, lon: 54.6511 },
  { iata: "TLV", name: "Ben Gurion International", city: "Tel Aviv", country: "Israel", lat: 32.0114, lon: 34.8867 },

  // Africa
  { iata: "JNB", name: "O.R. Tambo International", city: "Johannesburg", country: "South Africa", lat: -26.1392, lon: 28.246 },
  { iata: "CPT", name: "Cape Town International", city: "Cape Town", country: "South Africa", lat: -33.9715, lon: 18.6021 },
  { iata: "CMN", name: "Mohammed V International", city: "Casablanca", country: "Morocco", lat: 33.3675, lon: -7.5898 },
  { iata: "CAI", name: "Cairo International", city: "Cairo", country: "Egypt", lat: 30.1219, lon: 31.4056 },
  { iata: "NBO", name: "Jomo Kenyatta International", city: "Nairobi", country: "Kenya", lat: -1.3192, lon: 36.9278 },

  // Asia-Pacific
  { iata: "SIN", name: "Singapore Changi", city: "Singapore", country: "Singapore", lat: 1.3644, lon: 103.9915 },
  { iata: "HKG", name: "Hong Kong International", city: "Hong Kong", country: "China", lat: 22.308, lon: 113.9185 },
  { iata: "NRT", name: "Narita International", city: "Tokyo", country: "Japan", lat: 35.7647, lon: 140.3864 },
  { iata: "ICN", name: "Incheon International", city: "Seoul", country: "South Korea", lat: 37.4602, lon: 126.4407 },
  { iata: "BKK", name: "Suvarnabhumi", city: "Bangkok", country: "Thailand", lat: 13.69, lon: 100.7501 },
  { iata: "KUL", name: "Kuala Lumpur International", city: "Kuala Lumpur", country: "Malaysia", lat: 2.7456, lon: 101.71 },
  { iata: "SGN", name: "Tan Son Nhat International", city: "Ho Chi Minh City", country: "Vietnam", lat: 10.8188, lon: 106.6519 },
  { iata: "MNL", name: "Ninoy Aquino International", city: "Manila", country: "Philippines", lat: 14.5086, lon: 121.0197 },
  { iata: "SYD", name: "Sydney Kingsford Smith", city: "Sydney", country: "Australia", lat: -33.9461, lon: 151.1772 },
  { iata: "MEL", name: "Melbourne Airport", city: "Melbourne", country: "Australia", lat: -37.6733, lon: 144.8433 },
  { iata: "PER", name: "Perth Airport", city: "Perth", country: "Australia", lat: -31.9403, lon: 115.9672 },
  { iata: "AKL", name: "Auckland Airport", city: "Auckland", country: "New Zealand", lat: -37.0082, lon: 174.792 },
  { iata: "DEL", name: "Indira Gandhi International", city: "New Delhi", country: "India", lat: 28.5562, lon: 77.1 },
  { iata: "BOM", name: "Chhatrapati Shivaji Maharaj", city: "Mumbai", country: "India", lat: 19.0896, lon: 72.8656 },

  // South America
  { iata: "GRU", name: "Sao Paulo-Guarulhos", city: "Sao Paulo", country: "Brazil", lat: -23.4356, lon: -46.4731 },
  { iata: "GIG", name: "Rio de Janeiro-Galeao", city: "Rio de Janeiro", country: "Brazil", lat: -22.81, lon: -43.2506 },
  { iata: "FOR", name: "Pinto Martins International", city: "Fortaleza", country: "Brazil", lat: -3.7763, lon: -38.5326 },
  { iata: "EZE", name: "Ministro Pistarini", city: "Buenos Aires", country: "Argentina", lat: -34.8222, lon: -58.5358 },
  { iata: "SCL", name: "Santiago International", city: "Santiago", country: "Chile", lat: -33.393, lon: -70.7858 },
  { iata: "BOG", name: "El Dorado International", city: "Bogota", country: "Colombia", lat: 4.7016, lon: -74.1469 },
  { iata: "LIM", name: "Jorge Chavez International", city: "Lima", country: "Peru", lat: -12.0219, lon: -77.1143 },
];

/**
 * Search airports by IATA code, name, or city. Returns top matches.
 */
export function searchAirports(query: string, limit = 8): Airport[] {
  if (!query || query.length < 1) return [];
  const q = query.toLowerCase().trim();

  // Exact IATA match gets top priority
  const exactIata = AIRPORTS.filter((a) => a.iata.toLowerCase() === q);

  // Then partial matches scored by relevance
  const matches = AIRPORTS
    .filter((a) => !exactIata.includes(a))
    .filter((a) =>
      a.iata.toLowerCase().includes(q) ||
      a.city.toLowerCase().includes(q) ||
      a.name.toLowerCase().includes(q) ||
      a.country.toLowerCase().includes(q)
    )
    .sort((a, b) => {
      // Prioritize city/IATA starts-with matches
      const aStarts = a.city.toLowerCase().startsWith(q) || a.iata.toLowerCase().startsWith(q) ? 0 : 1;
      const bStarts = b.city.toLowerCase().startsWith(q) || b.iata.toLowerCase().startsWith(q) ? 0 : 1;
      return aStarts - bStarts;
    });

  return [...exactIata, ...matches].slice(0, limit);
}
