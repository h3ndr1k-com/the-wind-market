// Airport metadata for the city/airport autocomplete in origin pickers.
//
// Sourced from two places:
//   1. AIRPORTS — manually curated global hubs (~190) with proper city/airport
//      names. The user types "Toronto" and gets YYZ.
//   2. KITE_SPOTS — every spot's nearestAirport gets auto-synthesized into an
//      entry, so niche kite-destination airports (TPS Trapani, BVC Boa Vista,
//      MZG Magong, etc.) appear in the autocomplete without needing a manual
//      entry. The synthesized entries use the spot's country as a city proxy
//      and include all spot names that share the airport, so typing a spot
//      name finds its nearest airport.
//
// HOW TO EXTEND:
//   - For named hubs (where users will type a city), add to AIRPORTS below.
//   - For kite-destination airports, just add the IATA in spots-data.ts —
//     the autocomplete picks it up automatically.

import { KITE_SPOTS } from "@/lib/spots-data";

export interface Airport {
  iata: string;     // 3-letter IATA code, uppercase
  city: string;     // user-friendly city name
  country: string;  // user-friendly country name
  name: string;     // common airport name (no "International Airport" suffix)
  currency: string; // ISO 4217 — what the destination region uses
}

export const AIRPORTS: Airport[] = [
  // North America — USD/CAD
  { iata: "JFK", city: "New York", country: "USA", name: "John F. Kennedy", currency: "USD" },
  { iata: "LGA", city: "New York", country: "USA", name: "LaGuardia", currency: "USD" },
  { iata: "EWR", city: "Newark", country: "USA", name: "Newark Liberty", currency: "USD" },
  { iata: "LAX", city: "Los Angeles", country: "USA", name: "Los Angeles", currency: "USD" },
  { iata: "SFO", city: "San Francisco", country: "USA", name: "San Francisco", currency: "USD" },
  { iata: "SEA", city: "Seattle", country: "USA", name: "Sea-Tac", currency: "USD" },
  { iata: "ORD", city: "Chicago", country: "USA", name: "O'Hare", currency: "USD" },
  { iata: "MDW", city: "Chicago", country: "USA", name: "Midway", currency: "USD" },
  { iata: "ATL", city: "Atlanta", country: "USA", name: "Hartsfield-Jackson", currency: "USD" },
  { iata: "DFW", city: "Dallas", country: "USA", name: "Dallas/Fort Worth", currency: "USD" },
  { iata: "IAH", city: "Houston", country: "USA", name: "George Bush", currency: "USD" },
  { iata: "MIA", city: "Miami", country: "USA", name: "Miami", currency: "USD" },
  { iata: "FLL", city: "Fort Lauderdale", country: "USA", name: "Fort Lauderdale-Hollywood", currency: "USD" },
  { iata: "MCO", city: "Orlando", country: "USA", name: "Orlando", currency: "USD" },
  { iata: "BOS", city: "Boston", country: "USA", name: "Logan", currency: "USD" },
  { iata: "PHL", city: "Philadelphia", country: "USA", name: "Philadelphia", currency: "USD" },
  { iata: "DCA", city: "Washington", country: "USA", name: "Reagan National", currency: "USD" },
  { iata: "IAD", city: "Washington", country: "USA", name: "Dulles", currency: "USD" },
  { iata: "DEN", city: "Denver", country: "USA", name: "Denver", currency: "USD" },
  { iata: "PHX", city: "Phoenix", country: "USA", name: "Sky Harbor", currency: "USD" },
  { iata: "LAS", city: "Las Vegas", country: "USA", name: "Harry Reid", currency: "USD" },
  { iata: "SAN", city: "San Diego", country: "USA", name: "San Diego", currency: "USD" },
  { iata: "DTW", city: "Detroit", country: "USA", name: "Detroit Metropolitan", currency: "USD" },
  { iata: "MSP", city: "Minneapolis", country: "USA", name: "Minneapolis-Saint Paul", currency: "USD" },
  { iata: "AUS", city: "Austin", country: "USA", name: "Austin-Bergstrom", currency: "USD" },
  { iata: "TPA", city: "Tampa", country: "USA", name: "Tampa", currency: "USD" },
  { iata: "PDX", city: "Portland", country: "USA", name: "Portland", currency: "USD" },
  { iata: "HNL", city: "Honolulu", country: "USA", name: "Daniel K. Inouye", currency: "USD" },
  { iata: "OGG", city: "Maui", country: "USA", name: "Kahului", currency: "USD" },
  { iata: "CLT", city: "Charlotte", country: "USA", name: "Charlotte Douglas", currency: "USD" },
  { iata: "MSY", city: "New Orleans", country: "USA", name: "Louis Armstrong", currency: "USD" },

  { iata: "YUL", city: "Montreal", country: "Canada", name: "Pierre Elliott Trudeau", currency: "CAD" },
  { iata: "YYZ", city: "Toronto", country: "Canada", name: "Pearson", currency: "CAD" },
  { iata: "YVR", city: "Vancouver", country: "Canada", name: "Vancouver", currency: "CAD" },
  { iata: "YYC", city: "Calgary", country: "Canada", name: "Calgary", currency: "CAD" },
  { iata: "YOW", city: "Ottawa", country: "Canada", name: "Macdonald-Cartier", currency: "CAD" },
  { iata: "YEG", city: "Edmonton", country: "Canada", name: "Edmonton", currency: "CAD" },
  { iata: "YHZ", city: "Halifax", country: "Canada", name: "Halifax Stanfield", currency: "CAD" },

  // Europe — EUR/GBP/CHF/SEK/NOK/DKK
  { iata: "LHR", city: "London", country: "UK", name: "Heathrow", currency: "GBP" },
  { iata: "LGW", city: "London", country: "UK", name: "Gatwick", currency: "GBP" },
  { iata: "STN", city: "London", country: "UK", name: "Stansted", currency: "GBP" },
  { iata: "LTN", city: "London", country: "UK", name: "Luton", currency: "GBP" },
  { iata: "MAN", city: "Manchester", country: "UK", name: "Manchester", currency: "GBP" },
  { iata: "EDI", city: "Edinburgh", country: "UK", name: "Edinburgh", currency: "GBP" },
  { iata: "GLA", city: "Glasgow", country: "UK", name: "Glasgow", currency: "GBP" },

  { iata: "CDG", city: "Paris", country: "France", name: "Charles de Gaulle", currency: "EUR" },
  { iata: "ORY", city: "Paris", country: "France", name: "Orly", currency: "EUR" },
  { iata: "NCE", city: "Nice", country: "France", name: "Côte d'Azur", currency: "EUR" },
  { iata: "MRS", city: "Marseille", country: "France", name: "Marseille Provence", currency: "EUR" },

  { iata: "AMS", city: "Amsterdam", country: "Netherlands", name: "Schiphol", currency: "EUR" },
  { iata: "BRU", city: "Brussels", country: "Belgium", name: "Brussels", currency: "EUR" },

  { iata: "FRA", city: "Frankfurt", country: "Germany", name: "Frankfurt", currency: "EUR" },
  { iata: "MUC", city: "Munich", country: "Germany", name: "Munich", currency: "EUR" },
  { iata: "BER", city: "Berlin", country: "Germany", name: "Berlin Brandenburg", currency: "EUR" },
  { iata: "DUS", city: "Düsseldorf", country: "Germany", name: "Düsseldorf", currency: "EUR" },
  { iata: "HAM", city: "Hamburg", country: "Germany", name: "Hamburg", currency: "EUR" },

  { iata: "MAD", city: "Madrid", country: "Spain", name: "Barajas", currency: "EUR" },
  { iata: "BCN", city: "Barcelona", country: "Spain", name: "El Prat", currency: "EUR" },
  { iata: "AGP", city: "Málaga", country: "Spain", name: "Costa del Sol", currency: "EUR" },
  { iata: "VLC", city: "Valencia", country: "Spain", name: "Valencia", currency: "EUR" },
  { iata: "TFS", city: "Tenerife", country: "Spain", name: "Tenerife South", currency: "EUR" },
  { iata: "LPA", city: "Las Palmas", country: "Spain", name: "Gran Canaria", currency: "EUR" },
  { iata: "ACE", city: "Lanzarote", country: "Spain", name: "Lanzarote", currency: "EUR" },
  { iata: "FUE", city: "Fuerteventura", country: "Spain", name: "Fuerteventura", currency: "EUR" },
  // Gibraltar serves Tarifa / Cádiz kite spots — must be curated so the city
  // is not synthesized as "Spain" (spot country) on deals cards.
  { iata: "GIB", city: "Gibraltar", country: "Gibraltar", name: "Gibraltar", currency: "GBP" },

  { iata: "FCO", city: "Rome", country: "Italy", name: "Fiumicino", currency: "EUR" },
  { iata: "MXP", city: "Milan", country: "Italy", name: "Malpensa", currency: "EUR" },
  { iata: "VCE", city: "Venice", country: "Italy", name: "Marco Polo", currency: "EUR" },
  { iata: "NAP", city: "Naples", country: "Italy", name: "Capodichino", currency: "EUR" },
  { iata: "BDS", city: "Brindisi", country: "Italy", name: "Salento", currency: "EUR" },
  { iata: "BRI", city: "Bari", country: "Italy", name: "Karol Wojtyła", currency: "EUR" },

  { iata: "ATH", city: "Athens", country: "Greece", name: "Eleftherios Venizelos", currency: "EUR" },
  { iata: "HER", city: "Heraklion", country: "Greece", name: "Nikos Kazantzakis", currency: "EUR" },
  { iata: "RHO", city: "Rhodes", country: "Greece", name: "Diagoras", currency: "EUR" },

  { iata: "DUB", city: "Dublin", country: "Ireland", name: "Dublin", currency: "EUR" },
  { iata: "HEL", city: "Helsinki", country: "Finland", name: "Helsinki-Vantaa", currency: "EUR" },
  { iata: "LIS", city: "Lisbon", country: "Portugal", name: "Humberto Delgado", currency: "EUR" },
  { iata: "OPO", city: "Porto", country: "Portugal", name: "Francisco Sá Carneiro", currency: "EUR" },
  { iata: "FAO", city: "Faro", country: "Portugal", name: "Faro", currency: "EUR" },
  { iata: "VIE", city: "Vienna", country: "Austria", name: "Vienna", currency: "EUR" },

  { iata: "ZRH", city: "Zurich", country: "Switzerland", name: "Zurich", currency: "CHF" },
  { iata: "GVA", city: "Geneva", country: "Switzerland", name: "Geneva", currency: "CHF" },
  { iata: "BSL", city: "Basel", country: "Switzerland", name: "EuroAirport", currency: "CHF" },

  { iata: "ARN", city: "Stockholm", country: "Sweden", name: "Arlanda", currency: "SEK" },
  { iata: "GOT", city: "Gothenburg", country: "Sweden", name: "Landvetter", currency: "SEK" },
  { iata: "OSL", city: "Oslo", country: "Norway", name: "Gardermoen", currency: "NOK" },
  { iata: "BGO", city: "Bergen", country: "Norway", name: "Bergen", currency: "NOK" },
  { iata: "CPH", city: "Copenhagen", country: "Denmark", name: "Kastrup", currency: "DKK" },
  { iata: "KEF", city: "Reykjavík", country: "Iceland", name: "Keflavík", currency: "ISK" },

  { iata: "PRG", city: "Prague", country: "Czech Republic", name: "Václav Havel", currency: "CZK" },
  { iata: "BUD", city: "Budapest", country: "Hungary", name: "Ferenc Liszt", currency: "HUF" },
  { iata: "WAW", city: "Warsaw", country: "Poland", name: "Chopin", currency: "PLN" },
  { iata: "KRK", city: "Kraków", country: "Poland", name: "John Paul II", currency: "PLN" },
  { iata: "OTP", city: "Bucharest", country: "Romania", name: "Henri Coandă", currency: "RON" },
  { iata: "SOF", city: "Sofia", country: "Bulgaria", name: "Sofia", currency: "BGN" },
  { iata: "ZAG", city: "Zagreb", country: "Croatia", name: "Franjo Tuđman", currency: "EUR" },
  { iata: "SPU", city: "Split", country: "Croatia", name: "Split", currency: "EUR" },
  { iata: "DBV", city: "Dubrovnik", country: "Croatia", name: "Dubrovnik", currency: "EUR" },

  { iata: "IST", city: "Istanbul", country: "Turkey", name: "Istanbul", currency: "TRY" },
  { iata: "SAW", city: "Istanbul", country: "Turkey", name: "Sabiha Gökçen", currency: "TRY" },
  { iata: "AYT", city: "Antalya", country: "Turkey", name: "Antalya", currency: "TRY" },

  // South America — BRL/MXN/ARS/CLP/COP/PEN
  { iata: "GRU", city: "São Paulo", country: "Brazil", name: "Guarulhos", currency: "BRL" },
  { iata: "GIG", city: "Rio de Janeiro", country: "Brazil", name: "Galeão", currency: "BRL" },
  { iata: "BSB", city: "Brasília", country: "Brazil", name: "Brasília", currency: "BRL" },
  { iata: "FOR", city: "Fortaleza", country: "Brazil", name: "Pinto Martins", currency: "BRL" },
  { iata: "REC", city: "Recife", country: "Brazil", name: "Guararapes", currency: "BRL" },
  { iata: "SSA", city: "Salvador", country: "Brazil", name: "Deputado Luís Eduardo Magalhães", currency: "BRL" },

  { iata: "MEX", city: "Mexico City", country: "Mexico", name: "Benito Juárez", currency: "MXN" },
  { iata: "CUN", city: "Cancún", country: "Mexico", name: "Cancún", currency: "MXN" },
  { iata: "GDL", city: "Guadalajara", country: "Mexico", name: "Miguel Hidalgo y Costilla", currency: "MXN" },
  { iata: "PVR", city: "Puerto Vallarta", country: "Mexico", name: "Licenciado Gustavo Díaz Ordaz", currency: "MXN" },
  { iata: "SJD", city: "Los Cabos", country: "Mexico", name: "Los Cabos", currency: "MXN" },

  { iata: "EZE", city: "Buenos Aires", country: "Argentina", name: "Ministro Pistarini", currency: "ARS" },
  { iata: "AEP", city: "Buenos Aires", country: "Argentina", name: "Aeroparque Jorge Newbery", currency: "ARS" },
  { iata: "PMY", city: "Puerto Madryn", country: "Argentina", name: "El Tehuelche", currency: "ARS" },
  { iata: "REL", city: "Trelew", country: "Argentina", name: "Almirante Zar", currency: "ARS" },
  { iata: "BRC", city: "Bariloche", country: "Argentina", name: "Teniente Luis Candelaria", currency: "ARS" },
  { iata: "SCL", city: "Santiago", country: "Chile", name: "Arturo Merino Benítez", currency: "CLP" },
  { iata: "BOG", city: "Bogotá", country: "Colombia", name: "El Dorado", currency: "COP" },
  { iata: "LIM", city: "Lima", country: "Peru", name: "Jorge Chávez", currency: "PEN" },
  { iata: "MVD", city: "Montevideo", country: "Uruguay", name: "Carrasco", currency: "UYU" },

  // Asia — CNY/HKD/SGD/THB/IDR/MYR/PHP/VND/INR/JPY/KRW/TWD
  { iata: "PEK", city: "Beijing", country: "China", name: "Capital", currency: "CNY" },
  { iata: "PVG", city: "Shanghai", country: "China", name: "Pudong", currency: "CNY" },
  { iata: "CAN", city: "Guangzhou", country: "China", name: "Baiyun", currency: "CNY" },
  { iata: "SZX", city: "Shenzhen", country: "China", name: "Bao'an", currency: "CNY" },
  { iata: "HKG", city: "Hong Kong", country: "Hong Kong", name: "Hong Kong", currency: "HKD" },
  { iata: "TPE", city: "Taipei", country: "Taiwan", name: "Taoyuan", currency: "TWD" },
  { iata: "ICN", city: "Seoul", country: "South Korea", name: "Incheon", currency: "KRW" },
  { iata: "GMP", city: "Seoul", country: "South Korea", name: "Gimpo", currency: "KRW" },
  { iata: "HND", city: "Tokyo", country: "Japan", name: "Haneda", currency: "JPY" },
  { iata: "NRT", city: "Tokyo", country: "Japan", name: "Narita", currency: "JPY" },
  { iata: "KIX", city: "Osaka", country: "Japan", name: "Kansai", currency: "JPY" },
  { iata: "FUK", city: "Fukuoka", country: "Japan", name: "Fukuoka", currency: "JPY" },
  { iata: "OKA", city: "Okinawa", country: "Japan", name: "Naha", currency: "JPY" },
  { iata: "SIN", city: "Singapore", country: "Singapore", name: "Changi", currency: "SGD" },
  { iata: "BKK", city: "Bangkok", country: "Thailand", name: "Suvarnabhumi", currency: "THB" },
  { iata: "DMK", city: "Bangkok", country: "Thailand", name: "Don Mueang", currency: "THB" },
  { iata: "HKT", city: "Phuket", country: "Thailand", name: "Phuket", currency: "THB" },
  { iata: "DPS", city: "Bali", country: "Indonesia", name: "Ngurah Rai", currency: "IDR" },
  { iata: "CGK", city: "Jakarta", country: "Indonesia", name: "Soekarno-Hatta", currency: "IDR" },
  { iata: "LOP", city: "Lombok", country: "Indonesia", name: "Lombok", currency: "IDR" },
  { iata: "KUL", city: "Kuala Lumpur", country: "Malaysia", name: "KLIA", currency: "MYR" },
  { iata: "MNL", city: "Manila", country: "Philippines", name: "Ninoy Aquino", currency: "PHP" },
  { iata: "CEB", city: "Cebu", country: "Philippines", name: "Mactan-Cebu", currency: "PHP" },
  { iata: "SGN", city: "Ho Chi Minh", country: "Vietnam", name: "Tan Son Nhat", currency: "VND" },
  { iata: "HAN", city: "Hanoi", country: "Vietnam", name: "Noi Bai", currency: "VND" },
  { iata: "DEL", city: "Delhi", country: "India", name: "Indira Gandhi", currency: "INR" },
  { iata: "BOM", city: "Mumbai", country: "India", name: "Chhatrapati Shivaji", currency: "INR" },
  { iata: "BLR", city: "Bangalore", country: "India", name: "Kempegowda", currency: "INR" },
  { iata: "GOI", city: "Goa", country: "India", name: "Dabolim", currency: "INR" },

  // Middle East — AED/SAR/QAR/KWD/OMR/ILS
  { iata: "DXB", city: "Dubai", country: "UAE", name: "Dubai", currency: "AED" },
  { iata: "AUH", city: "Abu Dhabi", country: "UAE", name: "Abu Dhabi", currency: "AED" },
  { iata: "DOH", city: "Doha", country: "Qatar", name: "Hamad", currency: "QAR" },
  { iata: "RUH", city: "Riyadh", country: "Saudi Arabia", name: "King Khalid", currency: "SAR" },
  { iata: "JED", city: "Jeddah", country: "Saudi Arabia", name: "King Abdulaziz", currency: "SAR" },
  { iata: "KWI", city: "Kuwait City", country: "Kuwait", name: "Kuwait", currency: "KWD" },
  { iata: "MCT", city: "Muscat", country: "Oman", name: "Muscat", currency: "OMR" },
  { iata: "TLV", city: "Tel Aviv", country: "Israel", name: "Ben Gurion", currency: "ILS" },

  // Oceania — AUD/NZD
  { iata: "SYD", city: "Sydney", country: "Australia", name: "Kingsford Smith", currency: "AUD" },
  { iata: "MEL", city: "Melbourne", country: "Australia", name: "Tullamarine", currency: "AUD" },
  { iata: "BNE", city: "Brisbane", country: "Australia", name: "Brisbane", currency: "AUD" },
  { iata: "PER", city: "Perth", country: "Australia", name: "Perth", currency: "AUD" },
  { iata: "OOL", city: "Gold Coast", country: "Australia", name: "Gold Coast", currency: "AUD" },
  { iata: "CNS", city: "Cairns", country: "Australia", name: "Cairns", currency: "AUD" },
  { iata: "DRW", city: "Darwin", country: "Australia", name: "Darwin", currency: "AUD" },
  { iata: "AKL", city: "Auckland", country: "New Zealand", name: "Auckland", currency: "NZD" },
  { iata: "WLG", city: "Wellington", country: "New Zealand", name: "Wellington", currency: "NZD" },
  { iata: "CHC", city: "Christchurch", country: "New Zealand", name: "Christchurch", currency: "NZD" },
  { iata: "NOU", city: "Nouméa", country: "New Caledonia", name: "La Tontouta", currency: "XPF" },
  { iata: "PPT", city: "Papeete", country: "French Polynesia", name: "Faa'a", currency: "XPF" },
  { iata: "RAR", city: "Rarotonga", country: "Cook Islands", name: "Rarotonga", currency: "NZD" },
  { iata: "AIT", city: "Aitutaki", country: "Cook Islands", name: "Aitutaki", currency: "NZD" },

  // Africa — ZAR/EGP/MAD/KES/TND
  { iata: "JNB", city: "Johannesburg", country: "South Africa", name: "O.R. Tambo", currency: "ZAR" },
  { iata: "CPT", city: "Cape Town", country: "South Africa", name: "Cape Town", currency: "ZAR" },
  { iata: "DUR", city: "Durban", country: "South Africa", name: "King Shaka", currency: "ZAR" },
  { iata: "CAI", city: "Cairo", country: "Egypt", name: "Cairo", currency: "EGP" },
  { iata: "HRG", city: "Hurghada", country: "Egypt", name: "Hurghada", currency: "EGP" },
  { iata: "RMF", city: "Marsa Alam", country: "Egypt", name: "Marsa Alam", currency: "EGP" },
  { iata: "SSH", city: "Sharm El Sheikh", country: "Egypt", name: "Sharm El Sheikh", currency: "EGP" },
  { iata: "CMN", city: "Casablanca", country: "Morocco", name: "Mohammed V", currency: "MAD" },
  { iata: "RAK", city: "Marrakesh", country: "Morocco", name: "Menara", currency: "MAD" },
  { iata: "TNG", city: "Tangier", country: "Morocco", name: "Ibn Battouta", currency: "MAD" },
  { iata: "AGA", city: "Agadir", country: "Morocco", name: "Al Massira", currency: "MAD" },
  { iata: "ESU", city: "Essaouira", country: "Morocco", name: "Mogador", currency: "MAD" },
  { iata: "NBO", city: "Nairobi", country: "Kenya", name: "Jomo Kenyatta", currency: "KES" },
  { iata: "MBA", city: "Mombasa", country: "Kenya", name: "Moi", currency: "KES" },
  { iata: "TUN", city: "Tunis", country: "Tunisia", name: "Carthage", currency: "TND" },
  { iata: "DJE", city: "Djerba", country: "Tunisia", name: "Zarzis", currency: "TND" },
  { iata: "MRU", city: "Mauritius", country: "Mauritius", name: "Sir Seewoosagur Ramgoolam", currency: "MUR" },
  { iata: "RRG", city: "Rodrigues", country: "Mauritius", name: "Sir Gaëtan Duval", currency: "MUR" },
  { iata: "NDB", city: "Nouadhibou", country: "Mauritania", name: "Nouadhibou", currency: "MRU" },
  { iata: "WVB", city: "Walvis Bay", country: "Namibia", name: "Walvis Bay", currency: "NAD" },
  { iata: "WDH", city: "Windhoek", country: "Namibia", name: "Hosea Kutako", currency: "NAD" },
  { iata: "LUD", city: "Lüderitz", country: "Namibia", name: "Lüderitz", currency: "NAD" },

  // Caribbean — DOP/CVE/XCD
  { iata: "PUJ", city: "Punta Cana", country: "Dominican Republic", name: "Punta Cana", currency: "DOP" },
  { iata: "SDQ", city: "Santo Domingo", country: "Dominican Republic", name: "Las Américas", currency: "DOP" },
  { iata: "POP", city: "Puerto Plata", country: "Dominican Republic", name: "Gregorio Luperón", currency: "DOP" },
  { iata: "SID", city: "Sal", country: "Cape Verde", name: "Amílcar Cabral", currency: "CVE" },
  { iata: "BVC", city: "Boa Vista", country: "Cape Verde", name: "Aristides Pereira", currency: "CVE" },
  { iata: "VXE", city: "São Vicente", country: "Cape Verde", name: "Cesária Évora", currency: "CVE" },
  { iata: "SXM", city: "Sint Maarten", country: "Sint Maarten", name: "Princess Juliana", currency: "USD" },
  { iata: "BGI", city: "Bridgetown", country: "Barbados", name: "Grantley Adams", currency: "BBD" },
  { iata: "ANU", city: "Antigua", country: "Antigua", name: "V. C. Bird", currency: "XCD" },
  // Caribbean kite hubs that would otherwise synthesize city=country (or the
  // wrong first-spot country when multiple nations share an IATA).
  { iata: "AUA", city: "Aruba", country: "Aruba", name: "Queen Beatrix", currency: "AWG" },
  { iata: "BON", city: "Bonaire", country: "Bonaire", name: "Flamingo", currency: "USD" },
  { iata: "CUR", city: "Curaçao", country: "Curaçao", name: "Hato", currency: "ANG" },
  { iata: "SVD", city: "St. Vincent", country: "Saint Vincent and the Grenadines", name: "Argyle", currency: "XCD" },
  { iata: "UNI", city: "Union Island", country: "Saint Vincent and the Grenadines", name: "Union Island", currency: "XCD" },
];

// Country → ISO 4217 currency. Used when synthesizing entries from KITE_SPOTS
// for airports that aren't in the curated AIRPORTS list. Covers every country
// that appears as a kite destination; unknown countries fall back to EUR.
const COUNTRY_CURRENCY: Record<string, string> = {
  // Americas
  USA: "USD", "United States": "USD", Canada: "CAD", Mexico: "MXN",
  Brazil: "BRL", Argentina: "ARS", Chile: "CLP", Colombia: "COP",
  Peru: "PEN", Uruguay: "UYU", Venezuela: "VES", Ecuador: "USD",
  Panama: "USD", "Costa Rica": "CRC", Nicaragua: "NIO", Honduras: "HNL",
  Belize: "BZD", Cuba: "CUP", "Dominican Republic": "DOP", Bahamas: "BSD",
  Jamaica: "JMD", Haiti: "HTG", "Cayman Islands": "KYD",
  Antigua: "XCD", "Antigua and Barbuda": "XCD", "Saint Lucia": "XCD",
  "Saint Vincent and the Grenadines": "XCD", Grenada: "XCD", Dominica: "XCD",
  "Saint Kitts and Nevis": "XCD", Anguilla: "XCD",
  Barbados: "BBD", "Trinidad and Tobago": "TTD",
  "Sint Maarten": "USD", "Saint Martin": "EUR",
  Aruba: "AWG", Bonaire: "USD", "Curaçao": "ANG", Curacao: "ANG",
  // Eurozone
  Germany: "EUR", France: "EUR", Italy: "EUR", Spain: "EUR",
  Portugal: "EUR", Netherlands: "EUR", Belgium: "EUR", Austria: "EUR",
  Greece: "EUR", Ireland: "EUR", Finland: "EUR", Estonia: "EUR",
  Latvia: "EUR", Lithuania: "EUR", Slovenia: "EUR", Slovakia: "EUR",
  Croatia: "EUR", Cyprus: "EUR", Malta: "EUR", Luxembourg: "EUR",
  Monaco: "EUR", "San Marino": "EUR", Vatican: "EUR",
  // Other Europe
  UK: "GBP", "United Kingdom": "GBP", Switzerland: "CHF",
  Sweden: "SEK", Norway: "NOK", Denmark: "DKK", Iceland: "ISK",
  Poland: "PLN", "Czech Republic": "CZK", Czechia: "CZK", Hungary: "HUF",
  Romania: "RON", Bulgaria: "BGN", Serbia: "RSD", Albania: "ALL",
  "Bosnia and Herzegovina": "BAM", Macedonia: "MKD", "North Macedonia": "MKD",
  Turkey: "TRY", Russia: "RUB", Ukraine: "UAH", Belarus: "BYN",
  Moldova: "MDL", Georgia: "GEL", Armenia: "AMD",
  // Africa
  Morocco: "MAD", Tunisia: "TND", Algeria: "DZD", Egypt: "EGP",
  Libya: "LYD", "South Africa": "ZAR", Namibia: "NAD", Botswana: "BWP",
  Mozambique: "MZN", Tanzania: "TZS", Kenya: "KES", Uganda: "UGX",
  Madagascar: "MGA", Mauritania: "MRU", Mauritius: "MUR", Seychelles: "SCR",
  "Réunion": "EUR", Reunion: "EUR", Mayotte: "EUR",
  "Cape Verde": "CVE", Senegal: "XOF", "Ivory Coast": "XOF",
  "Côte d'Ivoire": "XOF", Ghana: "GHS", Togo: "XOF", Benin: "XOF",
  Nigeria: "NGN", Cameroon: "XAF", Gabon: "XAF",
  "Sao Tome and Principe": "STN",
  // Middle East
  UAE: "AED", "United Arab Emirates": "AED", "Saudi Arabia": "SAR",
  Qatar: "QAR", Kuwait: "KWD", Oman: "OMR", Bahrain: "BHD",
  Yemen: "YER", Israel: "ILS", Jordan: "JOD", Lebanon: "LBP",
  // Asia
  India: "INR", "Sri Lanka": "LKR", Pakistan: "PKR", Bangladesh: "BDT",
  Nepal: "NPR", Maldives: "MVR",
  China: "CNY", "Hong Kong": "HKD", Macao: "MOP", Taiwan: "TWD",
  Japan: "JPY", "South Korea": "KRW",
  Thailand: "THB", Vietnam: "VND", Cambodia: "KHR", Laos: "LAK",
  Myanmar: "MMK", Malaysia: "MYR", Singapore: "SGD",
  Indonesia: "IDR", Philippines: "PHP", Brunei: "BND",
  // Oceania
  Australia: "AUD", "New Zealand": "NZD",
  Fiji: "FJD", Vanuatu: "VUV", "New Caledonia": "XPF",
  "French Polynesia": "XPF", Samoa: "WST", Tonga: "TOP",
  "Solomon Islands": "SBD", "Papua New Guinea": "PGK",
  "Cook Islands": "NZD",
};

function currencyForCountry(country: string): string {
  return COUNTRY_CURRENCY[country] ?? "EUR";
}

// Public variant used by useCurrency to derive a currency from a free-text
// `homeBase` value when the user typed a city but never picked one from the
// autocomplete (so homeAirport is still empty). Returns null when no match
// so callers can fall through cleanly instead of getting a wrong "EUR".
export function currencyForCountryName(country: string | null | undefined): string | null {
  if (!country) return null;
  return COUNTRY_CURRENCY[country.trim()] ?? null;
}

// Synthesize Airport entries from KITE_SPOTS for any IATAs not in the
// curated AIRPORTS list above. Multiple spots may share one airport (e.g.
// TPS = Trapani serves 6 Sicilian spots) — we group them and put all spot
// names in the searchable `name` field so users can find the airport by
// typing any associated spot name.
function synthesizeFromSpots(): Airport[] {
  const curatedIatas = new Set(AIRPORTS.map((a) => a.iata.toUpperCase()));
  const byIata = new Map<string, { country: string; spotNames: string[] }>();

  for (const spot of KITE_SPOTS) {
    const iata = spot.nearestAirport?.toUpperCase() ?? "";
    if (!iata || !/^[A-Z]{3}$/.test(iata)) continue;
    if (curatedIatas.has(iata)) continue;

    const existing = byIata.get(iata);
    if (existing) {
      existing.spotNames.push(spot.name);
    } else {
      byIata.set(iata, { country: spot.country, spotNames: [spot.name] });
    }
  }

  return Array.from(byIata.entries()).map(([iata, { country, spotNames }]) => {
    const sample = spotNames.slice(0, 3).join(", ");
    const remainder = spotNames.length > 3 ? ` (+${spotNames.length - 3} more)` : "";
    return {
      iata,
      // Best available city proxy — we don't store airport city for
      // synthesized entries. Country reads sensibly in the suggestion row.
      city: country,
      country,
      // Spot names go in `name` so the token-prefix matcher finds the
      // airport when the user types a kite-spot name.
      name: `near ${sample}${remainder}`,
      currency: currencyForCountry(country),
    };
  });
}

// Unified airport list used by all lookup/search functions. Built once at
// module load. Curated entries always take precedence — synthesized entries
// only fill gaps, never override the proper city/name on a hub.
export const ALL_AIRPORTS: Airport[] = [
  ...AIRPORTS,
  ...synthesizeFromSpots(),
];

// Quick-lookup map by IATA. Built once at module load.
const BY_IATA = new Map<string, Airport>(
  ALL_AIRPORTS.map((a) => [a.iata.toUpperCase(), a])
);

export function getAirportByIata(iata: string | null | undefined): Airport | undefined {
  if (!iata) return undefined;
  return BY_IATA.get(iata.toUpperCase());
}

/**
 * Short place label for route strings ("Gibraltar → Aruba"). Prefers the
 * airport city; falls back to a real airport name, then IATA. Curated hubs
 * (GIB, AUA, …) must win over spot-synthesized entries that used the spot
 * country as city ("Spain → Aruba").
 */
export function airportCityLabel(iata: string | null | undefined): string {
  if (!iata) return "—";
  const code = iata.toUpperCase();
  const a = BY_IATA.get(code);
  if (!a) return code;
  const city = a.city?.trim();
  if (city) return city;
  const name = a.name?.trim();
  if (name && !/^near\s/i.test(name)) return name;
  return code;
}

// Token-prefix matcher. Splits the query into whitespace-separated tokens and
// requires every token to prefix-match some haystack token (city, country,
// name, IATA). "new yor" → both tokens prefix-match in "New York" + "JFK".
//
// Score: lower is better. IATA exact match wins (0). City prefix is next
// best. Adds a small penalty per matched token's position so multi-word
// prefixes outrank scattered substring hits.
export function searchAirports(query: string, limit = 8): Airport[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  // Exact 3-letter IATA short-circuit — common when users paste a known code.
  if (q.length === 3 && /^[a-z]{3}$/.test(q)) {
    const exact = BY_IATA.get(q.toUpperCase());
    if (exact) return [exact];
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ a: Airport; score: number }> = [];

  for (const a of ALL_AIRPORTS) {
    const haystack = [a.city, a.country, a.name, a.iata]
      .join(" ")
      .toLowerCase()
      .split(/\s+|[-,()'’]/)
      .filter(Boolean);

    let allTokensMatch = true;
    let score = 0;
    for (const t of tokens) {
      const matchIdx = haystack.findIndex((h) => h.startsWith(t));
      if (matchIdx === -1) {
        allTokensMatch = false;
        break;
      }
      score += matchIdx; // earlier matches score lower (better)
    }
    if (!allTokensMatch) continue;

    // Boost: IATA exact match always wins. City prefix beats name/country.
    if (a.iata.toLowerCase() === q) score -= 100;
    else if (a.city.toLowerCase().startsWith(q)) score -= 50;

    scored.push({ a, score });
  }

  scored.sort((x, y) => x.score - y.score);
  return scored.slice(0, limit).map((s) => s.a);
}
