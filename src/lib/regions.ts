import { Region } from "@/types";

// Country → Region mapping for all spots in spots-data.ts.
// Keep in sync with the Region union in src/types/index.ts.
// Mexico: classified as North America (standard geographic) even though
// culturally often grouped with Central America.
// Canary Islands: politically Spain but kept as a distinct display name.
export const COUNTRY_TO_REGION: Record<string, Region> = {
  // Europe
  "Spain": "Europe",
  "Canary Islands": "Europe",
  "Greece": "Europe",
  "Italy": "Europe",
  "Portugal": "Europe",
  "Denmark": "Europe",
  "Germany": "Europe",

  // Africa
  "Morocco": "Africa",
  "South Africa": "Africa",
  "Mauritius": "Africa",
  "Tanzania": "Africa",
  "Egypt": "Africa",
  "Cape Verde": "Africa",
  "Kenya": "Africa",
  "Madagascar": "Africa",

  // Middle East
  "Oman": "Middle East",
  "Israel": "Middle East",

  // Caribbean
  "Dominican Republic": "Caribbean",
  "Aruba": "Caribbean",
  "Turks and Caicos": "Caribbean",
  "Barbados": "Caribbean",
  "Trinidad and Tobago": "Caribbean",
  "Bahamas": "Caribbean",

  // South America
  "Brazil": "South America",
  "Peru": "South America",
  "Venezuela": "South America",
  "Colombia": "South America",
  "Uruguay": "South America",

  // Central America
  "El Salvador": "Central America",
  "Panama": "Central America",
  "Nicaragua": "Central America",

  // North America
  "Mexico": "North America",
  "Hawaii, USA": "North America",
  "Oregon, USA": "North America",
  "North Carolina, USA": "North America",
  "Florida, USA": "North America",
  "Texas, USA": "North America",
  "California, USA": "North America",

  // Asia
  "Vietnam": "Asia",
  "Philippines": "Asia",
  "Thailand": "Asia",
  "Sri Lanka": "Asia",
  "Indonesia": "Asia",
  "Japan": "Asia",

  // Oceania
  "Australia": "Oceania",
  "New Zealand": "Oceania",
  "Fiji": "Oceania",
  "French Polynesia": "Oceania",
};

export function regionForCountry(country: string): Region | null {
  return COUNTRY_TO_REGION[country] ?? null;
}
