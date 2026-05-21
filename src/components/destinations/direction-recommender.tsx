"use client";

import { useMemo } from "react";
import type { HourlyWind, KiteSpot } from "@/types";
import { degreesToCardinal } from "@/lib/utils";
import { spotDirectionData, type Destination } from "@/lib/destinations";

interface DirectionRecommenderProps {
  destination: Destination;
  forecasts: Record<string, HourlyWind[]>;
  hasDirectionData: boolean;
}

// Single recommendation slot — one 6-hour block of forecast time + the best
// matching constituent for that wind direction.
interface RecommenderSlot {
  label: string; // "Today 12:00", "Tomorrow 18:00"
  windSpeedKts: number;
  windDirectionDeg: number;
  bestSpot: KiteSpot | null;
}

const SIX_HOURS_PER_BLOCK = 6;
const BLOCKS_PER_DAY = 24 / SIX_HOURS_PER_BLOCK;
const DAYS_LOOKAHEAD = 3; // surface the next 3 days' 6-hr blocks → 12 slots

function blockLabel(date: Date): string {
  const now = new Date();
  const sameDay =
    date.getUTCFullYear() === now.getUTCFullYear() &&
    date.getUTCMonth() === now.getUTCMonth() &&
    date.getUTCDate() === now.getUTCDate();
  const tomorrow = new Date(now);
  tomorrow.setUTCDate(now.getUTCDate() + 1);
  const isTomorrow =
    date.getUTCFullYear() === tomorrow.getUTCFullYear() &&
    date.getUTCMonth() === tomorrow.getUTCMonth() &&
    date.getUTCDate() === tomorrow.getUTCDate();
  const hour = String(date.getUTCHours()).padStart(2, "0") + ":00";
  if (sameDay) return `Today ${hour}`;
  if (isTomorrow) return `Tomorrow ${hour}`;
  const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
  return `${weekday} ${hour}`;
}

// Bucket compass directions — only used when usableDirections is set on a spot.
function degreesToCompass(
  deg: number,
): "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW" {
  const normalized = (((deg % 360) + 360) % 360 + 22.5) % 360;
  const buckets = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
  return buckets[Math.floor(normalized / 45)];
}

// Pick the constituent spot whose usableDirections contains the wind direction,
// tie-breaking by shoreNormalDeg proximity (closer to cross-shore wins).
// Returns null when no spot has usableDirections set, signalling the caller
// to render the "data coming soon" affordance instead.
function bestSpotForBlock(
  destination: Destination,
  windDirectionDeg: number,
): KiteSpot | null {
  const compass = degreesToCompass(windDirectionDeg);
  const candidates: { spot: KiteSpot; shoreDistance: number }[] = [];
  for (const spot of destination.spots) {
    // Routes through spotDirectionData so OSM-derived SPOT_DIRECTIONS is
    // consulted instead of the empty `spot.usableDirections` type field.
    const dir = spotDirectionData(spot);
    if (!dir || !dir.usableDirections.includes(compass)) continue;
    const shore = dir.shoreNormalDeg;
    const distance =
      typeof shore === "number"
        ? Math.min(
            Math.abs(((windDirectionDeg - shore) + 540) % 360 - 180),
            180,
          )
        : 90; // mid penalty for spots missing shoreNormal so usable-dir-only spots still rank
    candidates.push({ spot, shoreDistance: distance });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.shoreDistance - b.shoreDistance);
  return candidates[0].spot;
}

export function DirectionRecommender({
  destination,
  forecasts,
  hasDirectionData,
}: DirectionRecommenderProps) {
  const slots = useMemo<RecommenderSlot[]>(() => {
    if (!hasDirectionData) return [];
    // Pick the heroSpot's hourly forecast as the destination's reference
    // wind series. Every constituent has the same regional weather pattern;
    // the per-spot match is about cross-shore/onshore, not different wind
    // signatures.
    const heroSpot = destination.spots[0];
    const hourly = forecasts[heroSpot.id] ?? [];
    if (hourly.length === 0) return [];

    const result: RecommenderSlot[] = [];
    const samplesNeeded = DAYS_LOOKAHEAD * BLOCKS_PER_DAY;
    for (let i = 0; i < hourly.length && result.length < samplesNeeded; i++) {
      const h = hourly[i];
      const t = new Date(h.time);
      const hour = t.getUTCHours();
      if (hour % SIX_HOURS_PER_BLOCK !== 0) continue;
      const bestSpot = bestSpotForBlock(destination, h.windDirectionDeg);
      result.push({
        label: blockLabel(t),
        windSpeedKts: Math.round(h.windSpeedKts),
        windDirectionDeg: h.windDirectionDeg,
        bestSpot,
      });
    }
    return result;
  }, [destination, forecasts, hasDirectionData]);

  // No direction data on any constituent → graceful degradation per the
  // phase risk acceptance.
  if (!hasDirectionData) {
    return (
      <div className="bg-surface-container-low rounded-2xl border-2 border-white/20 p-6 sm:p-8">
        <h2 className="text-lg sm:text-xl font-headline font-bold tracking-tight">
          Wind-direction recommender
        </h2>
        <p className="text-sm text-on-surface-variant mt-2 leading-relaxed">
          Per-spot direction data is still being wired in (OSM coastlines).
          Once it lands, this panel will recommend the best constituent spot
          for each 6-hour block of the next 3 days — &ldquo;Today 12:00 — wind
          E 15kt &rarr; Boca Grandi (cross-on)&rdquo;. For now, every
          constituent spot rides every wind that arrives at this destination.
        </p>
      </div>
    );
  }

  if (slots.length === 0) {
    return (
      <div className="bg-surface-container-low rounded-2xl border-2 border-white/20 p-6 sm:p-8">
        <h2 className="text-lg sm:text-xl font-headline font-bold tracking-tight">
          Wind-direction recommender
        </h2>
        <p className="text-sm text-on-surface-variant mt-2 leading-relaxed">
          Wind forecast unavailable for this destination right now. Try again
          in a minute.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-surface-container-low rounded-2xl border-2 border-white/20 p-6 sm:p-8">
      <h2 className="text-lg sm:text-xl font-headline font-bold tracking-tight">
        Wind-direction recommender
      </h2>
      <p className="text-xs text-on-surface-variant mt-1 mb-4">
        Best constituent spot for each 6-hour block over the next {DAYS_LOOKAHEAD} days.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {slots.map((slot, idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-surface-container-high/60 border border-outline-variant/30"
          >
            <div className="flex-1 min-w-0">
              <p className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
                {slot.label}
              </p>
              <p className="text-sm tabular-nums">
                Wind <span className="font-semibold">{degreesToCardinal(slot.windDirectionDeg)}</span>{" "}
                {slot.windSpeedKts} kt
              </p>
            </div>
            <div className="text-right shrink-0">
              {slot.bestSpot ? (
                <>
                  <p className="text-[10px] uppercase tracking-widest font-bold text-primary">
                    Go to
                  </p>
                  <p className="text-sm font-semibold text-on-surface truncate max-w-[140px]">
                    {slot.bestSpot.name}
                  </p>
                </>
              ) : (
                <p className="text-xs text-on-surface-variant">No match</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
