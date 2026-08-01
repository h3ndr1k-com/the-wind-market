/**
 * Spot / location editorial-prose resolver.
 *
 * Lookup order (spots):
 *   1. SPOT_OVERRIDES — hand-written flagship prose, protected from regen.
 *   2. generated JSON — data-grounded prose from scripts/generate_spot_content.py.
 *   3. null — caller falls back to spot.description / a generic line.
 *
 * Keyed by spot.id (spots) and location.slug (locations), one-to-one with the
 * KITE_SPOTS / KITE_LOCATIONS rows. Mirrors the spot-images.ts resolver.
 *
 * The generated JSON is produced offline and committed; the resolver is a
 * synchronous in-bundle lookup, so it's safe from server or client components
 * and renders into the static HTML (the prose is what we want crawled).
 */

import spotGenerated from "./spot-content.generated.json";
import locationGenerated from "./location-content.generated.json";

export interface GeneratedContent {
  overview: string;
  model: string;
  generatedAt: string;
  dataHash: string;
}

// Hand-written flagship prose. Keyed by spot.id. Wins over the generated file
// and is never touched by the generation script — edit these directly.
const SPOT_OVERRIDES: Record<string, string> = {
  cabarete: `Cabarete sits on the Dominican Republic's north coast and is one of the Caribbean's most reliable thermal-wind spots. Side-shore trades build through the afternoon almost daily in season, giving Cabarete Bay its signature pattern of calm mornings for lessons and powered-up afternoons for freeride and waves. The water is a mix of flat-to-choppy inside the reef and rolling waves on the outside, so it suits everyone from first-timers to advanced riders working on strapless and wave riding.

Wind is most consistent from February through August, peaking in July at close to ten kiteable hours a day; the shoulder months of March, June and August are nearly as good. Winters run lighter and gustier. The nearest airport is Puerto Plata (POP), about 20 minutes away with direct links from North America and Europe, and the town itself is walkable with schools, rentals and board storage right on the beach.`,

  tarifa: `Tarifa, on Spain's southern tip where the Atlantic squeezes into the Strait of Gibraltar, is Europe's wind capital and blows hard for much of the year. Two competing systems drive it: the Levante, a strong, gusty easterly funnelled through the strait, and the Poniente, a cleaner west-southwesterly that comes onshore on the main beaches. That power and gust make Tarifa better suited to intermediate and advanced riders than to outright beginners, and conditions range from choppy bump-and-jump to real Atlantic waves depending on the beach.

The windiest stretch runs January through June, peaking in February at around thirteen kiteable hours a day, with a strong October making it close to a year-round destination. Summers stay windy but hotter and far busier. The nearest airport is Gibraltar (GIB), under an hour away, with Jerez and Málaga as larger alternatives feeding the wider Costa de la Luz.`,
};

const LOCATION_OVERRIDES: Record<string, string> = {};

const SPOT_GENERATED = spotGenerated as Record<string, GeneratedContent>;
const LOCATION_GENERATED = locationGenerated as Record<string, GeneratedContent>;

export function getSpotOverview(id?: string | null): string | null {
  if (!id) return null;
  return SPOT_OVERRIDES[id] ?? SPOT_GENERATED[id]?.overview ?? null;
}

/**
 * Short About teaser for spot detail UI (1–2 sentences / ~200 chars).
 * Full overview stays available via getSpotOverview for JSON-LD.
 */
export function getSpotAboutTeaser(
  id?: string | null,
  fallbackDescription?: string | null,
): string | null {
  const full = getSpotOverview(id) ?? fallbackDescription?.trim() ?? null;
  if (!full) return null;
  return truncateToTeaser(full);
}

function truncateToTeaser(text: string, maxLen = 200): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return cleaned;

  const sentences: string[] = [];
  let remaining = cleaned;
  while (sentences.length < 2) {
    const match = remaining.match(/^(.+?[.!?])(?:\s+|$)/);
    if (!match) break;
    const next = [...sentences, match[1]].join(" ");
    if (next.length > maxLen && sentences.length > 0) break;
    if (match[1].length > maxLen) break;
    sentences.push(match[1]);
    remaining = remaining.slice(match[0].length);
  }
  if (sentences.length > 0) return sentences.join(" ");

  if (cleaned.length <= maxLen) return cleaned;
  const truncated = cleaned.slice(0, maxLen);
  const lastSpace = truncated.lastIndexOf(" ");
  return `${(lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated).trimEnd()}…`;
}

export function getLocationOverview(slug?: string | null): string | null {
  if (!slug) return null;
  return LOCATION_OVERRIDES[slug] ?? LOCATION_GENERATED[slug]?.overview ?? null;
}

// Spot ids that have editorial prose — drives generateStaticParams so we
// prerender exactly the enriched pages. The set grows as content lands, no
// build-time fan-out to Open-Meteo (forecast hydrates client-side).
export function enrichedSpotIds(): string[] {
  return Array.from(
    new Set([...Object.keys(SPOT_OVERRIDES), ...Object.keys(SPOT_GENERATED)]),
  );
}

export function enrichedLocationSlugs(): string[] {
  return Array.from(
    new Set([
      ...Object.keys(LOCATION_OVERRIDES),
      ...Object.keys(LOCATION_GENERATED),
    ]),
  );
}
