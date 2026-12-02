"use client";

import { HourlyWind } from "@/types";
import { useMemo } from "react";
import { WIND_BRACKETS } from "@/lib/wind-color";

interface WindRoseProps {
  hourly: HourlyWind[];
  size?: number; // px, default 320
}

// 16-direction grid — matches the Windy reference. Each direction covers
// 22.5°, so a forecast hour at 12° rounds to N (idx 0), 30° rounds to NNE
// (idx 1), etc.
const DIRECTIONS = [
  "N", "NNE", "NE", "ENE",
  "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW",
  "W", "WNW", "NW", "NNW",
] as const;
const SLICE_DEG = 360 / DIRECTIONS.length; // 22.5°

// Radial scale = wind SPEED in knots. FIXED at 50 kt — the top of the last
// colour bracket — so the axis doesn't shift between days and a 40+ kt day is
// no longer flattened against a 40 kt cap. Rings sit at the bracket
// boundaries so the coloured bands hand off exactly at each ring.
export const ROSE_MAX_KTS = 50;
export const ROSE_RING_KTS = [10, 15, 20, 30, 50];

export function roseRadiusForKts(
  kts: number,
  minRadius: number,
  maxRadius: number,
): number {
  return (
    minRadius +
    ((maxRadius - minRadius) * Math.min(Math.max(kts, 0), ROSE_MAX_KTS)) /
      ROSE_MAX_KTS
  );
}

const SPEED_BANDS: [number, number, string, string][] = WIND_BRACKETS.map(
  (b) => [
    b.minKts,
    Number.isFinite(b.maxKts) ? b.maxKts : 50,
    b.hex,
    b.short,
  ],
);

export interface DirectionBucket {
  direction: string;
  angleDeg: number;
  total: number;
  bands: number[];
  avgKts: number;
  maxKts: number;
  maxGustKts: number;
}

export function bucketize(hourly: HourlyWind[]): DirectionBucket[] {
  const buckets: DirectionBucket[] = DIRECTIONS.map((dir, i) => ({
    direction: dir,
    angleDeg: i * SLICE_DEG,
    total: 0,
    bands: new Array(SPEED_BANDS.length).fill(0),
    avgKts: 0,
    maxKts: 0,
    maxGustKts: 0,
  }));

  const sumKts = new Array(DIRECTIONS.length).fill(0);

  for (const h of hourly) {
    const norm = ((h.windDirectionDeg % 360) + 360) % 360;
    const idx = Math.round(norm / SLICE_DEG) % DIRECTIONS.length;
    buckets[idx].total++;
    sumKts[idx] += h.windSpeedKts;
    if (h.windSpeedKts > buckets[idx].maxKts) {
      buckets[idx].maxKts = h.windSpeedKts;
    }
    const gust = h.gustSpeedKts ?? h.windSpeedKts;
    if (gust > buckets[idx].maxGustKts) {
      buckets[idx].maxGustKts = gust;
    }
    for (let b = 0; b < SPEED_BANDS.length; b++) {
      const [min, max] = SPEED_BANDS[b];
      if (h.windSpeedKts >= min && h.windSpeedKts < max) {
        buckets[idx].bands[b]++;
        break;
      }
    }
  }

  for (let i = 0; i < buckets.length; i++) {
    buckets[i].avgKts = buckets[i].total > 0 ? sumKts[i] / buckets[i].total : 0;
  }

  return buckets;
}

function gustArcPath(
  angleDeg: number,
  halfWidth: number,
  radius: number,
  cx: number,
  cy: number,
): string {
  const p1 = polarToCart(angleDeg - halfWidth, radius, cx, cy);
  const p2 = polarToCart(angleDeg + halfWidth, radius, cx, cy);
  return `M ${p1.x} ${p1.y} A ${radius} ${radius} 0 0 1 ${p2.x} ${p2.y}`;
}

function polarToCart(angle: number, radius: number, cx: number, cy: number) {
  const rad = ((angle - 90) * Math.PI) / 180;
  return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
}

function petalPath(
  angleDeg: number,
  innerRadius: number,
  outerRadius: number,
  halfWidth: number,
  cx: number,
  cy: number,
): string {
  const a1 = angleDeg - halfWidth;
  const a2 = angleDeg + halfWidth;
  const p1 = polarToCart(a1, innerRadius, cx, cy);
  const p2 = polarToCart(a1, outerRadius, cx, cy);
  const p3 = polarToCart(a2, outerRadius, cx, cy);
  const p4 = polarToCart(a2, innerRadius, cx, cy);
  return [
    `M ${p1.x} ${p1.y}`,
    `L ${p2.x} ${p2.y}`,
    `A ${outerRadius} ${outerRadius} 0 0 1 ${p3.x} ${p3.y}`,
    `L ${p4.x} ${p4.y}`,
    `A ${innerRadius} ${innerRadius} 0 0 0 ${p1.x} ${p1.y}`,
    "Z",
  ].join(" ");
}

// Wind rose follows Hendrik's reference (Windy.app style) but inverted:
// solid white background, black structural lines, multi-color petals to
// preserve speed encoding. Self-contained so it sits cleanly on top of
// the static B&W map underneath.
export function WindRose({ hourly, size = 320 }: WindRoseProps) {
  const buckets = useMemo(() => bucketize(hourly), [hourly]);

  const ringKts = ROSE_RING_KTS;

  const peakGustKts = useMemo(
    () => Math.round(Math.max(0, ...buckets.map((b) => b.maxGustKts))),
    [buckets],
  );

  const dominant = useMemo(() => {
    const best = buckets.reduce((a, b) => (b.total > a.total ? b : a), buckets[0]);
    const dirHours = hourly.filter((h) => {
      const norm = ((h.windDirectionDeg % 360) + 360) % 360;
      const idx = Math.round(norm / SLICE_DEG) % DIRECTIONS.length;
      return DIRECTIONS[idx] === best.direction;
    });
    const avgSpeed =
      dirHours.length > 0
        ? Math.round(
            dirHours.reduce((s, h) => s + h.windSpeedKts, 0) / dirHours.length,
          )
        : 0;
    return { direction: best.direction, avgSpeed };
  }, [buckets, hourly]);

  const viewBox = 320;
  const cx = viewBox / 2;
  const cy = viewBox / 2;
  const maxRadius = 130;
  const minRadius = 18;
  const petalHalfWidth = SLICE_DEG / 2 - 1;
  // Ink + halo colors come from CSS variables that flip per theme (see the
  // --rose-* definitions in src/app/globals.css). Dark mode: white ink on
  // dark map with a dark halo behind text. Light mode: dark ink on light bg
  // with a white halo. Centralized so theme toggling doesn't leave the rose
  // looking out of place.
  const INK_HEAVY = "var(--rose-ink-heavy)";
  const INK_MID = "var(--rose-ink-mid)";
  const INK_LIGHT = "var(--rose-ink-light)";
  const TEXT_HALO = "var(--rose-text-halo)";

  return (
    <div
      className="relative flex items-center justify-center w-full h-full"
      style={{ maxWidth: size, maxHeight: size }}
    >
      <svg
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Wind rose: dominant ${dominant.direction} at ${dominant.avgSpeed} kts sustained, peak gust ${peakGustKts} kts`}
      >
        {/* No disc background — rose is fully see-through so the map
            beneath (coastline, place names) reads through the chart. */}

        {/* Outer ring — heavy black border, the chart frame. */}
        <circle
          cx={cx}
          cy={cy}
          r={maxRadius}
          fill="none"
          stroke={INK_HEAVY}
          strokeWidth={1.2}
        />

        {/* Spokes — cardinal radii heavy, intercardinal light. */}
        {DIRECTIONS.map((_, i) => {
          const a = i * SLICE_DEG;
          const outer = polarToCart(a, maxRadius, cx, cy);
          const isCardinal = i % 4 === 0;
          return (
            <line
              key={`spoke-${i}`}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={isCardinal ? INK_MID : INK_LIGHT}
              strokeWidth={isCardinal ? 0.9 : 0.5}
            />
          );
        })}

        {/* Concentric knots rings — placed at WIND_BRACKETS boundaries
            (10/15/20/30/40 kt) so the ring scale visually divides the
            same speed tiers used by the petal colors. */}
        {ringKts.map((k) => {
          const r = roseRadiusForKts(k, minRadius, maxRadius);
          return (
            <circle
              key={`ring-${k}`}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={INK_MID}
              strokeWidth={0.7}
            />
          );
        })}

        {/* Inner disc — opposite-tone dot to keep the centre readout clean
            (dark in dark mode, light in light mode). Drives off --rose-center-disc. */}
        <circle
          cx={cx}
          cy={cy}
          r={minRadius}
          fill="var(--rose-center-disc)"
          stroke={INK_MID}
          strokeWidth={0.7}
        />

        {/* Petals — colored wedges per direction, stacked from inside out
            so the strongest wind sits at the tip. Black hairline outline
            keeps faint brackets visible on white. */}
        {buckets.map((bucket) => {
          // Continuous rainbow fill from 0 → peak kt for this direction.
          // Every bracket whose lower edge is below the peak gets painted
          // in its full color zone, so a petal reaching 22 kt shows the
          // complete dark-gray → light-gray → blue → partial-purple
          // sweep. Skips the "did any hour land in this exact bracket"
          // check — that gave you "only blue" when wind was concentrated.
          if (bucket.total === 0) return null;
          const kToR = (k: number) => roseRadiusForKts(k, minRadius, maxRadius);

          const wedges: { innerR: number; outerR: number; color: string }[] = [];
          for (let bi = 0; bi < SPEED_BANDS.length; bi++) {
            const [bandMinKts, bandMaxKtsRaw, color] = SPEED_BANDS[bi];
            if (bucket.maxKts <= bandMinKts) break;
            const bandMaxKts = Math.min(bandMaxKtsRaw, bucket.maxKts);
            wedges.push({
              innerR: kToR(bandMinKts),
              outerR: kToR(bandMaxKts),
              color,
            });
          }

          const gustR = kToR(bucket.maxGustKts);

          return (
            <g key={`petal-${bucket.direction}`}>
              {wedges.map((w, wi) => (
                <path
                  key={`${bucket.direction}-${wi}`}
                  d={petalPath(
                    bucket.angleDeg,
                    w.innerR,
                    w.outerR,
                    petalHalfWidth,
                    cx,
                    cy,
                  )}
                  fill={w.color}
                  stroke="rgba(0,0,0,0.5)"
                  strokeWidth={0.6}
                />
              ))}
              {bucket.maxGustKts > bucket.maxKts + 0.5 && (
                <path
                  d={gustArcPath(
                    bucket.angleDeg,
                    petalHalfWidth,
                    gustR,
                    cx,
                    cy,
                  )}
                  fill="none"
                  stroke={INK_HEAVY}
                  strokeWidth={1.6}
                  strokeDasharray="2.5 2"
                />
              )}
            </g>
          );
        })}

        {/* Ring labels — wind speed in knots at each bracket boundary. */}
        {ringKts.map((k) => {
          const r = roseRadiusForKts(k, minRadius, maxRadius);
          return (
            <text
              key={`ring-label-${k}`}
              x={cx + 2}
              y={cy - r + 1}
              textAnchor="start"
              dominantBaseline="central"
              fill={INK_HEAVY}
              className="text-[8px] font-bold tabular-nums"
              style={{
                paintOrder: "stroke",
                stroke: TEXT_HALO,
                strokeWidth: 3,
                strokeLinejoin: "round",
              }}
            >
              {k} kt
            </text>
          );
        })}

        {/* Direction labels — white weight outside the outer ring, with a
            dark text halo so they read against bright tile features. */}
        {DIRECTIONS.map((dir, i) => {
          const angle = i * SLICE_DEG;
          const isCardinal = dir.length === 1;
          const isIntercardinal = dir.length === 2;
          const labelRadius = maxRadius + (isCardinal ? 16 : 14);
          const pos = polarToCart(angle, labelRadius, cx, cy);
          return (
            <text
              key={`label-${dir}`}
              x={pos.x}
              y={pos.y}
              textAnchor="middle"
              dominantBaseline="central"
              fill={INK_HEAVY}
              className={`uppercase ${
                isCardinal
                  ? "text-[12px] font-bold"
                  : isIntercardinal
                    ? "text-[10px] font-semibold"
                    : "text-[8px] font-medium"
              }`}
              style={{
                letterSpacing: "0.05em",
                paintOrder: "stroke",
                stroke: TEXT_HALO,
                strokeWidth: 3,
                strokeLinejoin: "round",
              }}
              opacity={isCardinal ? 1 : isIntercardinal ? 0.85 : 0.6}
            >
              {dir}
            </text>
          );
        })}

        {/* Centre readout — dominant direction + avg speed, white with halo. */}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          dominantBaseline="central"
          fill={INK_HEAVY}
          className="text-[12px] font-bold tracking-widest"
          style={{
            paintOrder: "stroke",
            stroke: TEXT_HALO,
            strokeWidth: 3,
            strokeLinejoin: "round",
          }}
        >
          {dominant.direction}
        </text>
        <text
          x={cx}
          y={cy + 9}
          textAnchor="middle"
          dominantBaseline="central"
          fill={INK_HEAVY}
          className="text-[8px] font-semibold tabular-nums"
          opacity={0.85}
          style={{
            paintOrder: "stroke",
            stroke: TEXT_HALO,
            strokeWidth: 3,
            strokeLinejoin: "round",
          }}
        >
          {dominant.avgSpeed} KT
        </text>
      </svg>
    </div>
  );
}
