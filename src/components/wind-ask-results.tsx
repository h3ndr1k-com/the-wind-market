"use client";

import Link from "next/link";
import { StarRating } from "@/components/ui/star-rating";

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

export interface WindAskResultsData {
  answer: string;
  assumptions?: string[];
  forecast?: {
    source?: string;
    cacheAgeMin?: number | null;
    coveragePct?: number;
    window?: { depart: string; return: string } | null;
  };
  results: WindAskResultCard[];
  dealsHref?: string | null;
}

export function WindAskResults({
  answer,
  assumptions,
  forecast,
  results,
  dealsHref,
}: WindAskResultsData) {
  const age = forecast?.cacheAgeMin;
  const forecastLabel =
    forecast?.source === "open-meteo-cache"
      ? `Forecast ${
          age == null ? "from cache" : age <= 1 ? "just refreshed" : `${age} min old`
        } · ${forecast.coveragePct}% spot coverage`
      : forecast?.coveragePct === 0
        ? "Live forecast coverage unavailable"
        : null;

  return (
    <div className="space-y-3">
      <p className="text-sm text-on-surface whitespace-pre-wrap leading-relaxed">
        {answer}
      </p>
      {assumptions && assumptions.length > 0 && (
        <p className="text-[11px] text-on-surface-variant">
          Assumption: {assumptions.join(" · ")}
        </p>
      )}
      {forecastLabel && (
        <p className="text-[11px] text-on-surface-variant">{forecastLabel}</p>
      )}
      {results.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {results.map((r, idx) => (
            <li key={r.spotId}>
              <Link
                href={r.href}
                prefetch={false}
                className="block rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
                      #{idx + 1} · {r.country}
                    </div>
                    <div className="font-headline font-bold text-on-surface truncate">
                      {r.name}
                    </div>
                  </div>
                  <StarRating score={r.windValueStars} size="sm" showNumeric />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-on-surface-variant">
                  <span>
                    <span className="font-bold text-on-surface">
                      {Math.round(r.avgWindKts)}
                    </span>{" "}
                    kts avg
                  </span>
                  <span>
                    <span className="font-bold text-on-surface">
                      {Math.round(r.kiteableDaysPct)}%
                    </span>{" "}
                    rideable
                  </span>
                  {r.dominantDirection && (
                    <span>Dir {r.dominantDirection}</span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {dealsHref && (
        <p className="text-xs">
          <Link
            href={dealsHref}
            className="text-primary font-semibold hover:underline underline-offset-2"
          >
            Open matching Find Deals search
          </Link>
        </p>
      )}
    </div>
  );
}
