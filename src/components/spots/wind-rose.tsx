"use client";

import { HourlyWind } from "@/types";
import { useMemo } from "react";
import { WIND_BRACKETS } from "@/lib/wind-color";

interface WindRoseProps {
  hourly: HourlyWind[];
  size?: number; // px, default 280
}

const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

// Speed bands: [min, max, color, label]. Sourced from the shared WIND_BRACKETS
// so the wind rose, the Riding Time stacked bar, and per-kite rows all use
// the same color → wind-strength mapping. Open-ended top bracket capped at
// 50 kts for the rose's accumulator.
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
  bands: number[]; // count per speed band
}

function bucketize(hourly: HourlyWind[]): DirectionBucket[] {
  const buckets: DirectionBucket[] = DIRECTIONS.map((dir, i) => ({
    direction: dir,
    angleDeg: i * 45,
    total: 0,
    bands: new Array(SPEED_BANDS.length).fill(0),
  }));

  for (const h of hourly) {
    // Map degree to nearest direction index (0-7)
    const idx = Math.round(((h.windDirectionDeg % 360) + 360) % 360 / 45) % 8;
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
  // Rotate so 0° = North (up), clockwise
  const rad = ((angle - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function petalPath(
  angleDeg: number,
  innerRadius: number,
  outerRadius: number,
  halfWidth: number, // degrees
  cx: number,
  cy: number
): string {
  const a1 = angleDeg - halfWidth;
  const a2 = angleDeg + halfWidth;

  const p1 = polarToCart(a1, innerRadius, cx, cy);
  const p2 = polarToCart(a1, outerRadius, cx, cy);
  const p3 = polarToCart(a2, outerRadius, cx, cy);
  const p4 = polarToCart(a2, innerRadius, cx, cy);

  // Arc flag: always minor arc (0)
  return [
    `M ${p1.x} ${p1.y}`,
    `L ${p2.x} ${p2.y}`,
    `A ${outerRadius} ${outerRadius} 0 0 1 ${p3.x} ${p3.y}`,
    `L ${p4.x} ${p4.y}`,
    `A ${innerRadius} ${innerRadius} 0 0 0 ${p1.x} ${p1.y}`,
    "Z",
  ].join(" ");
}

export function WindRose({ hourly, size = 280 }: WindRoseProps) {
  const buckets = useMemo(() => bucketize(hourly), [hourly]);

  const totalHours = hourly.length || 1;
  const maxPct = Math.max(...buckets.map((b) => b.total / totalHours), 0.01);

  // Find dominant direction + avg speed
  const dominant = useMemo(() => {
    const best = buckets.reduce((a, b) => (b.total > a.total ? b : a), buckets[0]);
    const dirHours = hourly.filter((h) => {
      const idx = Math.round(((h.windDirectionDeg % 360) + 360) % 360 / 45) % 8;
      return DIRECTIONS[idx] === best.direction;
    });
    const avgSpeed =
      dirHours.length > 0
        ? Math.round(dirHours.reduce((s, h) => s + h.windSpeedKts, 0) / dirHours.length)
        : 0;
    return { direction: best.direction, avgSpeed, pct: Math.round((best.total / totalHours) * 100) };
  }, [buckets, hourly, totalHours]);

  const viewBox = 200;
  const cx = viewBox / 2;
  const cy = viewBox / 2;
  const maxRadius = 85;
  const minRadius = 20;
  const petalHalfWidth = 18; // degrees

  // Ring fractions where we draw a hairline + a percentage tick label.
  // Computed to match Windy-style increments: every 5% up to maxPct.
  const maxPctNice = Math.ceil(maxPct * 100 / 5) * 5; // round up to nearest 5%
  const ringTicks: number[] = [];
  for (let p = 5; p <= maxPctNice; p += 5) ringTicks.push(p / 100);

  return (
    <div className="flex flex-col items-center gap-4" style={{ width: size }}>
      <svg
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        width={size}
        height={size}
        role="img"
        aria-label={`Wind rose showing dominant wind from ${dominant.direction} at ${dominant.avgSpeed} knots`}
      >
        {/* Hairline ring grid — one per 5% step. Drawn before petals. */}
        {ringTicks.map((f) => (
          <circle
            key={`ring-${f}`}
            cx={cx}
            cy={cy}
            r={minRadius + (maxRadius - minRadius) * (f / maxPct)}
            fill="none"
            stroke="currentColor"
            className="text-outline-variant/30"
            strokeWidth={0.4}
          />
        ))}

        {/* Radial spokes through every cardinal direction — hairline */}
        {DIRECTIONS.map((_, i) => {
          const angle = i * 45;
          const outer = polarToCart(angle, maxRadius, cx, cy);
          return (
            <line
              key={`spoke-${i}`}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="currentColor"
              className="text-outline-variant/15"
              strokeWidth={0.4}
            />
          );
        })}

        {/* Petals — solid fill, hairline matching-color stroke */}
        {buckets.map((bucket) => {
          const pctOfMax = bucket.total / totalHours / maxPct;
          const totalRadius = minRadius + (maxRadius - minRadius) * pctOfMax;

          const cumulativePcts: { innerR: number; outerR: number; color: string }[] = [];
          let running = 0;
          for (let bi = 0; bi < SPEED_BANDS.length; bi++) {
            const count = bucket.bands[bi];
            const prevPct = running / (bucket.total || 1);
            running += count;
            const curPct = running / (bucket.total || 1);
            if (count > 0) {
              cumulativePcts.push({
                innerR: minRadius + (totalRadius - minRadius) * prevPct,
                outerR: minRadius + (totalRadius - minRadius) * curPct,
                color: SPEED_BANDS[bi][2],
              });
            }
          }

          return cumulativePcts.map((cp, ci) => (
            <path
              key={`${bucket.direction}-${ci}`}
              d={petalPath(bucket.angleDeg, cp.innerR, cp.outerR, petalHalfWidth, cx, cy)}
              fill={cp.color}
              stroke={cp.color}
              strokeWidth={0.5}
            />
          ));
        })}

        {/* Percentage tick labels on the rings — sit above center, like Windy */}
        {ringTicks.map((f) => {
          const r = minRadius + (maxRadius - minRadius) * (f / maxPct);
          return (
            <text
              key={`tick-${f}`}
              x={cx + 1}
              y={cy - r + 0.5}
              textAnchor="start"
              dominantBaseline="central"
              className="fill-on-surface-variant/70 text-[5.5px] font-medium tabular-nums"
            >
              {Math.round(f * 100)}%
            </text>
          );
        })}

        {/* Direction labels — light weight, generous tracking */}
        {DIRECTIONS.map((dir, i) => {
          const angle = i * 45;
          const pos = polarToCart(angle, maxRadius + 12, cx, cy);
          const isCardinal = dir.length === 1;
          return (
            <text
              key={`label-${dir}`}
              x={pos.x}
              y={pos.y}
              textAnchor="middle"
              dominantBaseline="central"
              className={`fill-on-surface uppercase ${
                isCardinal ? "text-[7px] font-bold" : "text-[6px] font-medium fill-on-surface-variant"
              }`}
              style={{ letterSpacing: "0.05em" }}
            >
              {dir}
            </text>
          );
        })}

        {/* Inner disc — keeps the petals from converging on a single point */}
        <circle cx={cx} cy={cy} r={minRadius} fill="none" stroke="currentColor" className="text-outline-variant/30" strokeWidth={0.4} />

        {/* Center label — dominant direction + avg speed, restrained type */}
        <text
          x={cx}
          y={cy - 3}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-on-surface text-[8px] font-bold tracking-widest"
        >
          {dominant.direction}
        </text>
        <text
          x={cx}
          y={cy + 6}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-on-surface-variant text-[6px] font-medium tabular-nums"
        >
          {dominant.avgSpeed}KT
        </text>
      </svg>

      {/* Legend — thin horizontal bars (instrument-panel style) instead of chips */}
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
