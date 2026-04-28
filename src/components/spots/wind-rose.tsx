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

const SPEED_BANDS: [number, number, string, string][] = WIND_BRACKETS.map(
  (b) => [
    b.minKts,
    Number.isFinite(b.maxKts) ? b.maxKts : 50,
    b.hex,
    b.short,
  ],
);

interface DirectionBucket {
  direction: string;
  angleDeg: number;
  total: number;
  bands: number[];
}

function bucketize(hourly: HourlyWind[]): DirectionBucket[] {
  const buckets: DirectionBucket[] = DIRECTIONS.map((dir, i) => ({
    direction: dir,
    angleDeg: i * SLICE_DEG,
    total: 0,
    bands: new Array(SPEED_BANDS.length).fill(0),
  }));

  for (const h of hourly) {
    const norm = ((h.windDirectionDeg % 360) + 360) % 360;
    const idx = Math.round(norm / SLICE_DEG) % DIRECTIONS.length;
    buckets[idx].total++;
    for (let b = 0; b < SPEED_BANDS.length; b++) {
      const [min, max] = SPEED_BANDS[b];
      if (h.windSpeedKts >= min && h.windSpeedKts < max) {
        buckets[idx].bands[b]++;
        break;
      }
    }
  }

  return buckets;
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

export function WindRose({ hourly, size = 320 }: WindRoseProps) {
  const buckets = useMemo(() => bucketize(hourly), [hourly]);

  const totalHours = hourly.length || 1;
  const maxFracObserved = Math.max(
    ...buckets.map((b) => b.total / totalHours),
    0.01,
  );
  // Round the chart's max-radius percentage UP to the next 5% step so the
  // outermost ring lines up with a clean tick label.
  const maxPct = Math.max(10, Math.ceil(maxFracObserved * 100 / 5) * 5);

  // Two ring tick percentages — like the Windy reference (5%, 10% by default;
  // adds extra steps if data climbs higher than 10%).
  const ringPcts: number[] = [];
  for (let p = 5; p <= maxPct; p += 5) ringPcts.push(p);

  // Dominant direction + avg speed for the centre readout.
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
  const petalHalfWidth = SLICE_DEG / 2 - 1; // small gap between petals

  // Direction label color — text-on-surface gives white in dark mode, dark
  // text in light mode. Cardinals (N/E/S/W) get heavy weight, intercardinals
  // are 30% smaller and lighter.
  return (
    <div
      className="relative flex flex-col items-center gap-4"
      style={{ width: size }}
    >
      <svg
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        width={size}
        height={size}
        role="img"
        aria-label={`Wind rose: dominant ${dominant.direction} at ${dominant.avgSpeed} kts`}
      >
        {/* Spokes — hairline cardinal-direction radii through the chart. */}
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
              className={
                isCardinal
                  ? "stroke-on-surface/40"
                  : "stroke-on-surface/15"
              }
              strokeWidth={isCardinal ? 0.8 : 0.5}
            />
          );
        })}

        {/* Concentric percentage rings — solid hairlines, not dashed. */}
        {ringPcts.map((p) => {
          const r = (p / maxPct) * (maxRadius - minRadius) + minRadius;
          return (
            <circle
              key={`ring-${p}`}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              className="stroke-on-surface/40"
              strokeWidth={0.8}
            />
          );
        })}

        {/* Petals — narrow, solid wedges per direction. Stacked from inside
            out so the strongest wind sits at the tip. */}
        {buckets.map((bucket) => {
          const frac = bucket.total / totalHours; // share of all hours
          const totalRadius =
            minRadius + ((maxRadius - minRadius) * frac) / (maxPct / 100);

          const wedges: { innerR: number; outerR: number; color: string }[] = [];
          let runningCount = 0;
          for (let bi = 0; bi < SPEED_BANDS.length; bi++) {
            const c = bucket.bands[bi];
            const prev = runningCount / (bucket.total || 1);
            runningCount += c;
            const cur = runningCount / (bucket.total || 1);
            if (c > 0) {
              wedges.push({
                innerR: minRadius + (totalRadius - minRadius) * prev,
                outerR: minRadius + (totalRadius - minRadius) * cur,
                color: SPEED_BANDS[bi][2],
              });
            }
          }

          return wedges.map((w, wi) => (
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
              stroke={w.color}
              strokeWidth={0.5}
            />
          ));
        })}

        {/* Ring labels — at the top of each ring, like Windy. */}
        {ringPcts.map((p) => {
          const r = (p / maxPct) * (maxRadius - minRadius) + minRadius;
          return (
            <text
              key={`ring-label-${p}`}
              x={cx + 2}
              y={cy - r + 1}
              textAnchor="start"
              dominantBaseline="central"
              className="fill-on-surface text-[8px] font-bold tabular-nums"
              style={{
                paintOrder: "stroke",
                stroke: "var(--color-surface-dim)",
                strokeWidth: 3,
                strokeLinejoin: "round",
              }}
            >
              {p}%
            </text>
          );
        })}

        {/* 0% label at center, sitting above the inner disc. */}
        <text
          x={cx}
          y={cy - minRadius - 3}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-on-surface text-[8px] font-bold tabular-nums"
          style={{
            paintOrder: "stroke",
            stroke: "var(--color-surface-dim)",
            strokeWidth: 3,
            strokeLinejoin: "round",
          }}
        >
          0%
        </text>

        {/* Direction labels — heavy weight outside the outer ring. */}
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
              className={`fill-on-surface uppercase ${
                isCardinal
                  ? "text-[12px] font-bold"
                  : isIntercardinal
                    ? "text-[10px] font-semibold"
                    : "text-[8px] font-medium fill-on-surface-variant"
              }`}
              style={{ letterSpacing: "0.05em" }}
            >
              {dir}
            </text>
          );
        })}

        {/* Centre readout — dominant direction + avg speed. */}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-on-surface text-[12px] font-bold tracking-widest"
          style={{
            paintOrder: "stroke",
            stroke: "var(--color-surface-dim)",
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
          className="fill-on-surface-variant text-[8px] font-semibold tabular-nums"
          style={{
            paintOrder: "stroke",
            stroke: "var(--color-surface-dim)",
            strokeWidth: 3,
            strokeLinejoin: "round",
          }}
        >
          {dominant.avgSpeed} KT
        </text>
      </svg>

      {/* Legend — thin colored bars + tabular labels */}
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5">
        {SPEED_BANDS.map(([, , color, label]) => (
          <div key={label} className="flex items-center gap-1.5">
            <span className="block h-[3px] w-5" style={{ backgroundColor: color }} />
            <span className="text-[10px] text-on-surface-variant font-medium tabular-nums tracking-wide">
              {label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
