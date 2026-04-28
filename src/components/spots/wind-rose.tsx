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

  return (
    <div className="flex flex-col items-center gap-3" style={{ width: size }}>
      <svg
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        width={size}
        height={size}
        className="drop-shadow-lg"
        role="img"
        aria-label={`Wind rose showing dominant wind from ${dominant.direction} at ${dominant.avgSpeed} knots`}
      >
        {/* Background circles */}
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <circle
            key={f}
            cx={cx}
            cy={cy}
            r={minRadius + (maxRadius - minRadius) * f}
            fill="none"
            stroke="currentColor"
            className="text-outline-variant/15"
            strokeWidth={0.5}
          />
        ))}

        {/* Cross lines */}
        {DIRECTIONS.map((_, i) => {
          const angle = i * 45;
          const outer = polarToCart(angle, maxRadius + 5, cx, cy);
          return (
            <line
              key={`line-${i}`}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="currentColor"
              className="text-outline-variant/10"
              strokeWidth={0.5}
            />
          );
        })}

        {/* Petals — render bands from outer to inner so inner overlaps */}
        {buckets.map((bucket) => {
          const pctOfMax = bucket.total / totalHours / maxPct;
          const totalRadius = minRadius + (maxRadius - minRadius) * pctOfMax;

          // Build cumulative bands from center out
          let cumulativeCount = 0;
          const bandPaths: { path: string; color: string }[] = [];

          // Reverse so we draw outer first (painter's algorithm: draw large first, small on top)
          const bandEntries = SPEED_BANDS.map((band, bi) => ({
            count: bucket.bands[bi],
            color: band[2],
          }));

          // Calculate cumulative from inside out, then render outside in
          const cumulativePcts: { innerR: number; outerR: number; color: string }[] = [];
          let running = 0;
          for (const entry of bandEntries) {
            const prevPct = running / (bucket.total || 1);
            running += entry.count;
            const curPct = running / (bucket.total || 1);

            if (entry.count > 0) {
              cumulativePcts.push({
                innerR: minRadius + (totalRadius - minRadius) * prevPct,
                outerR: minRadius + (totalRadius - minRadius) * curPct,
                color: entry.color,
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
              opacity={0.9}
            />
          ));
        })}

        {/* Direction labels */}
        {DIRECTIONS.map((dir, i) => {
          const angle = i * 45;
          const pos = polarToCart(angle, maxRadius + 13, cx, cy);
          return (
            <text
              key={`label-${dir}`}
              x={pos.x}
              y={pos.y}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-on-surface-variant text-[7px] font-bold uppercase"
            >
              {dir}
            </text>
          );
        })}

        {/* Center circle */}
        <circle cx={cx} cy={cy} r={minRadius - 2} className="fill-surface-dim" />
        <circle cx={cx} cy={cy} r={minRadius - 2} fill="none" stroke="currentColor" className="text-outline-variant/20" strokeWidth={0.5} />

        {/* Center text */}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-primary text-[11px] font-bold"
        >
          {dominant.direction}
        </text>
        <text
          x={cx}
          y={cy + 7}
          textAnchor="middle"
          dominantBaseline="central"
          className="fill-on-surface-variant text-[7px] font-medium"
        >
          {dominant.avgSpeed}kts
        </text>
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1">
        {SPEED_BANDS.map(([, , color, label]) => (
          <div key={label} className="flex items-center gap-1">
            <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: color }} />
            <span className="text-[9px] text-on-surface-variant font-medium">{label}kts</span>
          </div>
        ))}
      </div>
    </div>
  );
}
