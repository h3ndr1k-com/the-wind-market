// Rank worldwide fly-to spots on rideable wind for the next 3 days and
// persist the top cards per sport. Reads L2 first; Open-Meteo only for misses.
//
// Run via:  npx tsx scripts/refresh-trending.mjs
// Env:      NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// A failed or empty rank does not overwrite the previous snapshot.

import { KITE_SPOTS } from "../src/lib/spots-data.ts";
import {
  fetchAllWindForecasts,
  fetchCachedWindForecasts,
} from "../src/lib/wind-api.ts";
import { rankTrendingWorldwide } from "../src/lib/trending-rank.ts";
import {
  TRENDING_SPORTS,
  upsertPersistedTrendingCards,
} from "../src/lib/trending-store.ts";
import { filterFlyToDestinations } from "../src/lib/fly-to-spots.ts";

const startedAt = Date.now();
const flyTo = filterFlyToDestinations(KITE_SPOTS);

let forecasts = await fetchCachedWindForecasts(flyTo);
const missing = flyTo.filter((s) => {
  const h = forecasts.get(s.id);
  return !h || h.length === 0;
});
if (missing.length > 0) {
  const live = await fetchAllWindForecasts(missing);
  const merged = new Map(forecasts);
  for (const [id, hourly] of live) {
    if (hourly.length > 0) merged.set(id, hourly);
  }
  forecasts = merged;
}

const results = [];
for (const sport of TRENDING_SPORTS) {
  const cards = rankTrendingWorldwide(KITE_SPOTS, forecasts, sport);
  const wrote = await upsertPersistedTrendingCards(sport, cards);
  results.push({
    sport,
    cards: cards.length,
    wrote,
  });
}

const wroteAny = results.some((r) => r.wrote);
console.log(
  JSON.stringify({
    flyTo: flyTo.length,
    forecastSpots: [...forecasts.values()].filter((h) => h.length > 0).length,
    results,
    durationMs: Date.now() - startedAt,
  }),
);

if (!wroteAny) {
  console.error("refresh-trending: no sport snapshot written; previous row kept");
  process.exit(1);
}
