import { Region } from "@/types";

// Country → Region mapping for the 25 spots currently in spots-data.ts.
// Keep in sync with the Region union in src/types/index.ts.
// Mexico sits culturally in Central America but is typically classified as
// North America in geography — matching that here.
export const COUNTRY_TO_REGION: Record<string, Region> = {
  // Europe
  "Spain": "Europe",
  "Canary Islands": "Europe", // Canaries are politically Spain; kept distinct in spots-data
  "Greece": "Europe",
  // Africa
  "Morocco": "Africa",
  "South Africa": "Africa",
  "Mauritius": "Africa",
  "Tanzania": "Africa",
  "Egypt": "Africa",
  "Cape Verde": "Africa",
  // Caribbean
  "Dominican Republic": "Caribbean",
  // South America
  "Brazil": "South America",
  "Peru": "South America",
  "Venezuela": "South America",
  // North America
  "Mexico": "North America",
  "Hawaii, USA": "North America",
  "Oregon, USA": "North America",
  // Asia
  "Vietnam": "Asia",
  "Philippines": "Asia",
  // Oceania
  "Australia": "Oceania",
};

export function regionForCountry(country: string): Region | null {
  return COUNTRY_TO_REGION[country] ?? null;
}
