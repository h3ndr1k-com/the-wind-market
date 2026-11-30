import { Region } from "@/types";

// Country → Region mapping for spots-data.ts.
// Keep in sync with the Region union in src/types/index.ts.
// Source of truth for the same mapping in scripts/build_spots_data.py —
// when adding a country, update both files.
export const COUNTRY_TO_REGION: Record<string, Region> = {
  // Caribbean
  "Anguilla": "Caribbean", "Antigua and Barbuda": "Caribbean", "Aruba": "Caribbean",
  "Bahamas": "Caribbean", "Barbados": "Caribbean", "Bonaire": "Caribbean",
  "British Virgin Islands": "Caribbean",
  "Cayman Islands": "Caribbean", "Cuba": "Caribbean", "Curacao": "Caribbean",
  "Dominica": "Caribbean", "Dominican Republic": "Caribbean", "Grenada": "Caribbean",
  "Guadeloupe": "Caribbean", "Haiti": "Caribbean", "Jamaica": "Caribbean",
  "Martinique": "Caribbean", "Montserrat": "Caribbean", "Puerto Rico": "Caribbean",
  "Saint Kitts and Nevis": "Caribbean", "Saint Lucia": "Caribbean",
  "Saint Martin": "Caribbean",
  "Saint Vincent and the Grenadines": "Caribbean", "Sint Maarten": "Caribbean",
  "Trinidad and Tobago": "Caribbean", "Turks and Caicos": "Caribbean",
  "U.S. Virgin Islands": "Caribbean",

  // Central America
  "Belize": "Central America", "Costa Rica": "Central America",
  "El Salvador": "Central America", "Guatemala": "Central America",
  "Honduras": "Central America", "Nicaragua": "Central America",
  "Panama": "Central America",

  // North America
  "Canada": "North America", "Mexico": "North America",
  "United States": "North America",
  // Legacy display names from prior dataset (kept for back-compat).
  "Hawaii, USA": "North America", "Oregon, USA": "North America",
  "North Carolina, USA": "North America", "Florida, USA": "North America",
  "Texas, USA": "North America", "California, USA": "North America",

  // South America
  "Argentina": "South America", "Bolivia": "South America", "Brazil": "South America",
  "Chile": "South America", "Colombia": "South America", "Ecuador": "South America",
  "Peru": "South America", "Suriname": "South America", "Uruguay": "South America",
  "Venezuela": "South America",

  // Europe
  "Austria": "Europe", "Belgium": "Europe", "Bulgaria": "Europe", "Croatia": "Europe", "Cyprus": "Europe",
  "Denmark": "Europe", "Estonia": "Europe", "Finland": "Europe", "France": "Europe",
  "Germany": "Europe", "Greece": "Europe", "Iceland": "Europe", "Ireland": "Europe",
  "Italy": "Europe", "Latvia": "Europe", "Lithuania": "Europe", "Malta": "Europe",
  "Monaco": "Europe", "Netherlands": "Europe", "Norway": "Europe", "Poland": "Europe",
  "Portugal": "Europe", "Romania": "Europe", "Russia": "Europe", "Spain": "Europe",
  "Sweden": "Europe", "Turkey": "Europe", "Ukraine": "Europe",
  "United Kingdom": "Europe",
  // Legacy display name.
  "Canary Islands": "Europe",

  // Africa
  "Algeria": "Africa", "Angola": "Africa", "Benin": "Africa", "Cape Verde": "Africa",
  "Comoros": "Africa", "Djibouti": "Africa", "Egypt": "Africa", "Eritrea": "Africa",
  "Ethiopia": "Africa", "Ghana": "Africa", "Kenya": "Africa", "Madagascar": "Africa",
  "Mauritania": "Africa", "Mauritius": "Africa", "Morocco": "Africa",
  "Mozambique": "Africa", "Namibia": "Africa", "Senegal": "Africa",
  "Seychelles": "Africa", "Somalia": "Africa", "South Africa": "Africa",
  "Tanzania": "Africa", "Togo": "Africa", "Tunisia": "Africa",
  "Zambia": "Africa", "Zimbabwe": "Africa",

  // Middle East
  "Bahrain": "Middle East", "Israel": "Middle East", "Jordan": "Middle East",
  "Kuwait": "Middle East", "Lebanon": "Middle East", "Oman": "Middle East",
  "Qatar": "Middle East", "Saudi Arabia": "Middle East",
  "United Arab Emirates": "Middle East", "Yemen": "Middle East",

  // Asia
  "Cambodia": "Asia", "China": "Asia", "Hong Kong": "Asia", "India": "Asia",
  "Indonesia": "Asia", "Japan": "Asia", "Kazakhstan": "Asia",
  "Malaysia": "Asia", "Maldives": "Asia",
  "Philippines": "Asia", "Singapore": "Asia", "South Korea": "Asia",
  "Sri Lanka": "Asia", "Taiwan": "Asia", "Thailand": "Asia", "Vietnam": "Asia",

  // Oceania
  "Australia": "Oceania", "Cocos (Keeling) Islands": "Oceania",
  "Cook Islands": "Oceania", "Fiji": "Oceania", "French Polynesia": "Oceania",
  "New Caledonia": "Oceania", "New Zealand": "Oceania",
  "Papua New Guinea": "Oceania", "Samoa": "Oceania", "Tonga": "Oceania",
  "Vanuatu": "Oceania",
};

export function regionForCountry(country: string): Region | null {
  return COUNTRY_TO_REGION[country] ?? null;
}
