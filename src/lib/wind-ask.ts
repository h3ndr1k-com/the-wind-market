// Run a constrained wind ask: intent → existing ranking → templated answer.
// Forecast numbers always come from wind-api + scoring — never from the LLM.

import type { KiteSpot } from "@/types";
import { regionForCountry } from "@/lib/regions";
import { filterRecommendableSpots } from "@/lib/paused-countries";
import { getOriginRef } from "@/lib/origin-coords";
import {
  fetchCachedWindForecasts,
  getForecastCacheAgeMin,
} from "@/lib/wind-api";
import {
  calculateWindValueScore,
  rankSpotsForWindow,
} from "@/lib/scoring";
import { SPORT_CONFIG } from "@/lib/sport-config";
import { degreesToCardinal } from "@/lib/utils";
import type { WindAskIntent } from "@/lib/wind-ask-intent";

export const WIND_ASK_MAX_RESULTS = 8;

export interface WindAskResultCard {
  spotId: string;
  name: string;
  country: string;
  href: string;
  avgWindKts: number;
  peakWindKts: number;
  kiteableDaysPct: number;
  kiteableDays: number;
  totalDays: number;
  windValueStars: number;
  dominantDirection: string | null;
  conditions: string[];
  skillLevels: string[];
}

export interface WindAskResponse {
  answer: string;
  assumptions: string[];
  clarifyQuestion: string | null;
  filters: {
    kind: WindAskIntent["kind"];
    region: string | null;
    country: string | null;
    minWindKts: number;
    depart: string | null;
    return: string | null;
    spotIds: string[] | null;
  };
  results: WindAskResultCard[];
  forecast: {
    source: "open-meteo-cache" | "none";
    cacheAgeMin: number | null;
    coveragePct: number;
    window: { depart: string; return: string } | null;
  };
  dealsHref: string | null;
}

function filterPool(
  spots: KiteSpot[],
  intent: WindAskIntent,
): KiteSpot[] {
  let pool = filterRecommendableSpots(spots);

  if (intent.spotIds?.length) {
    const want = new Set(intent.spotIds);
    pool = pool.filter((s) => want.has(s.id));
  }
  if (intent.region) {
    pool = pool.filter((s) => regionForCountry(s.country) === intent.region);
  }
  if (intent.country) {
    const c = intent.country.toLowerCase();
    pool = pool.filter((s) => s.country.toLowerCase() === c);
  }
  return pool;
}

function buildDealsHref(intent: WindAskIntent, origin: string | null): string | null {
  if (intent.kind === "clarify") return null;
  const params = new URLSearchParams();
  if (origin) params.set("origin", origin);
  if (intent.region) {
    params.set("dest_type", "region");
    params.set("dest", intent.region);
  } else if (intent.country) {
    params.set("dest_type", "country");
    params.set("dest", intent.country);
  } else if (intent.spotIds?.length === 1) {
    params.set("dest_type", "spot");
    params.set("dest", intent.spotIds[0]);
  } else {
    params.set("dest_type", "world");
  }
  params.set("date_mode", "fixed");
  if (intent.depart) params.set("depart", intent.depart);
  if (intent.return) params.set("return", intent.return);
  const min = intent.minWindKts;
  if (min != null) params.set("min_wind", String(min));
  return `/deals?${params.toString()}`;
}

function formatAnswer(opts: {
  intent: WindAskIntent;
  results: WindAskResultCard[];
  minWindKts: number;
  depart: string;
  ret: string;
  coveragePct: number;
  cacheAgeMin: number | null;
  poolSize: number;
}): string {
  const {
    intent,
    results,
    minWindKts,
    depart,
    ret,
    coveragePct,
    cacheAgeMin,
    poolSize,
  } = opts;

  const place =
    intent.region ||
    intent.country ||
    (intent.kind === "compare" ? "your shortlist" : "worldwide");

  const ageLabel =
    cacheAgeMin == null
      ? "cache age unknown"
      : cacheAgeMin <= 1
        ? "just refreshed"
        : `updated ${cacheAgeMin} min ago`;

  const footer = `Based on Open-Meteo forecast · ${depart} → ${ret} · ${ageLabel}`;

  if (poolSize === 0) {
    return [
      `I don't have recommendable spots matching that place filter yet.`,
      `Try a broader region, or use Find Deals with Worldwide.`,
      footer,
    ].join("\n\n");
  }

  if (coveragePct < 10) {
    return [
      `Live forecast coverage is too thin right now to rank ${place} confidently (${Math.round(coveragePct)}% of spots have data).`,
      `Use Find Deals for the structured search, or try again after the wind cache warms.`,
      footer,
    ].join("\n\n");
  }

  if (results.length === 0) {
    return [
      `No spots in ${place} clear a solid session at ≥${minWindKts} kts for ${depart} → ${ret}.`,
      `Try lowering the wind floor, widening the date window, or switching region.`,
      footer,
    ].join("\n\n");
  }

  const lines = results.slice(0, 5).map((r, i) => {
    const ride =
      r.totalDays > 0
        ? `${Math.round(r.kiteableDaysPct)}% rideable daylight`
        : "limited forecast";
    return `${i + 1}. ${r.name} (${r.country}) — ${r.avgWindKts.toFixed(0)} kts avg, ${ride}, ${r.windValueStars.toFixed(1)}★`;
  });

  const lead =
    intent.kind === "compare"
      ? `Comparing your spots for ${depart} → ${ret} (≥${minWindKts} kts threshold):`
      : `Top wind picks for ${place} (${depart} → ${ret}, ≥${minWindKts} kts):`;

  return [lead, lines.join("\n"), footer].join("\n\n");
}

export async function runWindAsk(opts: {
  intent: WindAskIntent;
  spots: KiteSpot[];
  origin?: string | null;
}): Promise<WindAskResponse> {
  const { intent, spots } = opts;
  const origin = opts.origin?.toUpperCase() || null;
  const assumptions = [...(intent.assumptions ?? [])].filter(Boolean);
  const dealsHref = buildDealsHref(intent, origin);

  if (intent.kind === "clarify") {
    return {
      answer:
        intent.clarifyQuestion ??
        "What region, wind floor, or dates should I use?",
      assumptions,
      clarifyQuestion: intent.clarifyQuestion ?? "What should I search for?",
      filters: {
        kind: "clarify",
        region: null,
        country: null,
        minWindKts: SPORT_CONFIG.kite.minKts,
        depart: null,
        return: null,
        spotIds: null,
      },
      results: [],
      forecast: {
        source: "none",
        cacheAgeMin: null,
        coveragePct: 0,
        window: null,
      },
      dealsHref: null,
    };
  }

  const depart = intent.depart;
  const ret = intent.return;
  if (!depart || !ret || ret <= depart) {
    return {
      answer:
        "I need a valid date window inside the forecast horizon. Try “next week” or pick dates in Find Deals.",
      assumptions,
      clarifyQuestion: "Which dates should I use (within the next ~14 days)?",
      filters: {
        kind: intent.kind,
        region: intent.region ?? null,
        country: intent.country ?? null,
        minWindKts: intent.minWindKts ?? SPORT_CONFIG.kite.minKts,
        depart: depart ?? null,
        return: ret ?? null,
        spotIds: intent.spotIds ?? null,
      },
      results: [],
      forecast: {
        source: "none",
        cacheAgeMin: null,
        coveragePct: 0,
        window: null,
      },
      dealsHref,
    };
  }

  const minWindKts = intent.minWindKts ?? SPORT_CONFIG.kite.minKts;
  if (intent.minWindKts == null) {
    assumptions.push(`Using the kite baseline of ${minWindKts} kts.`);
  }

  const pool = filterPool(spots, intent);
  const originRef = origin ? getOriginRef(origin) : null;
  const userLocation = originRef
    ? { lat: originRef.lat, lon: originRef.lon }
    : null;

  // Cache-only path — same as /api/search. No Open-Meteo fan-out from user
  // questions (avoids arbitrary upstream calls from free-form input).
  const forecasts = await fetchCachedWindForecasts(pool, {
    backgroundRefresh: true,
    maxBackgroundRefreshes: Math.min(8, pool.length),
  });

  // Coverage is hours that overlap the requested window — cached hours outside
  // depart→return must not count as “we have forecast for this ask”.
  let withData = 0;
  forecasts.forEach((hourly) => {
    const inWindow = hourly.some((h) => {
      const d = h.time.split("T")[0];
      return d >= depart && d <= ret;
    });
    if (inWindow) withData += 1;
  });
  const coveragePct = pool.length === 0 ? 0 : (withData / pool.length) * 100;
  const cacheAgeMin = getForecastCacheAgeMin(pool);

  const ranked = rankSpotsForWindow(
    pool,
    forecasts,
    new Date(`${depart}T00:00:00`),
    new Date(`${ret}T00:00:00`),
    userLocation,
    minWindKts,
    "kite",
  );

  const cards: WindAskResultCard[] = [];
  for (const r of ranked) {
    if ((r.totalDays ?? 0) <= 0) continue;
    // Rideability is the gate — strong average wind alone must not surface
    // offshore / unusable spots as top picks.
    if ((r.kiteableDaysPct ?? 0) <= 0) continue;
    const { stars } = calculateWindValueScore({
      avgWindKts: r.avgWindSpeedKts,
      rideableHoursPct: r.kiteableDaysPct ?? 0,
      kiteableDaysPct: r.kiteableDaysPct ?? 0,
    });
    cards.push({
      spotId: r.spot.id,
      name: r.spot.name,
      country: r.spot.country,
      href: `/spots/${r.spot.id}`,
      avgWindKts: Math.round(r.avgWindSpeedKts * 10) / 10,
      peakWindKts: Math.round(r.peakWindSpeedKts * 10) / 10,
      kiteableDaysPct: Math.round(r.kiteableDaysPct ?? 0),
      kiteableDays: r.kiteableDays ?? 0,
      totalDays: r.totalDays ?? 0,
      windValueStars: stars,
      dominantDirection:
        r.dominantDirection != null
          ? degreesToCardinal(r.dominantDirection)
          : null,
      conditions: r.spot.conditions ?? [],
      skillLevels: r.spot.skillLevels ?? [],
    });
    if (cards.length >= WIND_ASK_MAX_RESULTS) break;
  }

  const answer = formatAnswer({
    intent,
    results: cards,
    minWindKts,
    depart,
    ret,
    coveragePct,
    cacheAgeMin,
    poolSize: pool.length,
  });

  return {
    answer,
    assumptions,
    clarifyQuestion: null,
    filters: {
      kind: intent.kind,
      region: intent.region ?? null,
      country: intent.country ?? null,
      minWindKts,
      depart,
      return: ret,
      spotIds: intent.spotIds ?? null,
    },
    results: cards,
    forecast: {
      source: withData > 0 ? "open-meteo-cache" : "none",
      cacheAgeMin,
      coveragePct: Math.round(coveragePct),
      window: { depart, return: ret },
    },
    dealsHref,
  };
}
