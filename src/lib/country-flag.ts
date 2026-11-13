// Map of country/region names (as used in KITE_SPOTS / curatedSpots) to
// ISO 3166-1 alpha-2 codes. Unicode flag emoji is built from the alpha-2
// using regional-indicator letters — no external library needed.
//
// Region-of-country names (e.g. "Hawaii, USA", "Canary Islands") collapse to
// the parent state's flag, since kite surfers reading the card care about
// "is this Spain or Greece?" more than political subdivision.
const NAME_TO_ISO2: Record<string, string> = {
  "Antigua and Barbuda": "AG",
  Argentina: "AR",
  Aruba: "AW",
  Australia: "AU",
  Austria: "AT",
  Bahamas: "BS",
  Barbados: "BB",
  Belgium: "BE",
  Bonaire: "BQ",
  Brazil: "BR",
  "California, USA": "US",
  Canada: "CA",
  "Canary Islands": "ES",
  "Cape Verde": "CV",
  "Cocos (Keeling) Islands": "CC",
  Colombia: "CO",
  Cuba: "CU",
  Curaçao: "CW",
  Curacao: "CW",
  Cyprus: "CY",
  Denmark: "DK",
  "Dominican Republic": "DO",
  Egypt: "EG",
  "El Salvador": "SV",
  Fiji: "FJ",
  "Florida, USA": "US",
  France: "FR",
  "French Polynesia": "PF",
  Gabon: "GA",
  Germany: "DE",
  Greece: "GR",
  Guadeloupe: "GP",
  "Hawaii, USA": "US",
  Honduras: "HN",
  Indonesia: "ID",
  Iran: "IR",
  Ireland: "IE",
  Israel: "IL",
  Italy: "IT",
  Japan: "JP",
  Kenya: "KE",
  Madagascar: "MG",
  Malta: "MT",
  Mauritius: "MU",
  Mexico: "MX",
  Montenegro: "ME",
  Morocco: "MA",
  Netherlands: "NL",
  "New Zealand": "NZ",
  Nicaragua: "NI",
  "North Carolina, USA": "US",
  Norway: "NO",
  Oman: "OM",
  "Oregon, USA": "US",
  Panama: "PA",
  Peru: "PE",
  Philippines: "PH",
  Poland: "PL",
  Portugal: "PT",
  "Puerto Rico": "PR",
  Russia: "RU",
  "Saint Martin": "MF",
  "Sint Maarten": "SX",
  Réunion: "RE",
  "South Africa": "ZA",
  Spain: "ES",
  "Sri Lanka": "LK",
  Sweden: "SE",
  Tanzania: "TZ",
  "Texas, USA": "US",
  Thailand: "TH",
  "Trinidad and Tobago": "TT",
  "Turks and Caicos": "TC",
  USA: "US",
  Ukraine: "UA",
  "United Kingdom": "GB",
  "United States": "US",
  Uruguay: "UY",
  Venezuela: "VE",
  Vietnam: "VN",
};

// 0x1F1E6 = Regional Indicator Symbol "A". Flag emoji = two regional
// indicators corresponding to the ISO2 letters.
function iso2ToFlag(iso2: string): string {
  if (!/^[A-Z]{2}$/.test(iso2)) return "";
  const base = 0x1f1e6;
  const a = iso2.charCodeAt(0) - "A".charCodeAt(0);
  const b = iso2.charCodeAt(1) - "A".charCodeAt(0);
  return String.fromCodePoint(base + a, base + b);
}

export function countryToFlag(country: string): string {
  const iso2 = NAME_TO_ISO2[country];
  if (!iso2) return "";
  return iso2ToFlag(iso2);
}
