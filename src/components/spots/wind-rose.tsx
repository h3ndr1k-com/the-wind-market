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

// Wind rose follows Hendrik's reference (Windy.app style) but inverted:
// solid white background, black structural lines, multi-color petals to
// preserve speed encoding. Self-contained so it sits cleanly on top of
// the static B&W map underneath.
export function WindRose({ hourly, size = 320 }: WindRoseProps) {
  const buckets = useMemo(() => bucketize(hourly), [hourly]);

  const totalHours = hourly.length || 1;
  const maxFracObserved = Math.max(
    ...buckets.map((b) => b.total / totalHours),
    0.01,
  );
  // Round the chart's max-radius percentage UP to a clean step. When the
  // dominant direction dominates (e.g. trade-wind spots at ~55%), step
  // labels by 10% or 20% so the rings stay readable instead of crowding
  // into 10+ overlapping numbers near the centre.
  const ringStep = maxFracObserved >= 0.4 ? 20 : maxFracObserved >= 0.2 ? 10 : 5;
  const maxPct = Math.max(
    ringStep * 2,
    Math.ceil((maxFracObserved * 100) / ringStep) * ringStep,
  );

  const ringPcts: number[] = [];
  for (let p = ringStep; p <= maxPct; p += ringStep) ringPcts.push(p);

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
  // Solid white disc just inside the outermost direction-label ring so
  // petals + grid sit on a clean white field. Sized a touch larger than
  // maxRadius so labels float on the disc edge, not on the map behind.
  const bgRadius = maxRadius + 22;

  // Black ink colors — opacity varies so cardinal spokes read heavier
  // than intercardinal ones, like a printed nautical chart.
  const INK_HEAVY = "#0a0a0a";
  const INK_MID = "rgba(10,10,10,0.55)";
  const INK_LIGHT = "rgba(10,10,10,0.25)";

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
        aria-label={`Wind rose: dominant ${dominant.direction} at ${dominant.avgSpeed} kts`}
      >
        {/* Translucent disc — allows the map to be seen beneath. */}
        <circle cx={cx} cy={cy} r={bgRadius} fill="rgba(255, 255, 255, 0.15)" />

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

        {/* Concentric percentage rings — solid black hairlines. */}
        {ringPcts.map((p) => {
          const r = (p / maxPct) * (maxRadius - minRadius) + minRadius;
          return (
            <circle
              key={`ring-${p}`}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={INK_MID}
              strokeWidth={0.7}
            />
          );
        })}

        {/* Inner disc — small white dot to keep the centre readout clean. */}
        <circle
          cx={cx}
          cy={cy}
          r={minRadius}
          fill="#ffffff"
          stroke={INK_MID}
          strokeWidth={0.7}
        />

        {/* Petals — colored wedges per direction, stacked from inside out
            so the strongest wind sits at the tip. Black hairline outline
            keeps faint brackets visible on white. */}
        {buckets.map((bucket) => {
          const frac = bucket.total / totalHours;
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
              stroke={INK_HEAVY}
              strokeWidth={0.6}
            />
          ));
        })}

        {/* Ring labels — black on white, tabular numerals. */}
        {ringPcts.map((p) => {
          const r = (p / maxPct) * (maxRadius - minRadius) + minRadius;
          return (
            <text
              key={`ring-label-${p}`}
              x={cx + 2}
              y={cy - r + 1}
              textAnchor="start"
              dominantBaseline="central"
              fill={INK_HEAVY}
              className="text-[8px] font-bold tabular-nums"
              style={{
                paintOrder: "stroke",
                stroke: "#ffffff",
                strokeWidth: 3,
                strokeLinejoin: "round",
              }}
            >
              {p}%
            </text>
          );
        })}

        {/* 0% label sitting just above the inner disc. */}
        <text
          x={cx}
          y={cy - minRadius - 3}
          textAnchor="middle"
          dominantBaseline="central"
          fill={INK_HEAVY}
          className="text-[8px] font-bold tabular-nums"
          style={{
            paintOrder: "stroke",
            stroke: "#ffffff",
            strokeWidth: 3,
            strokeLinejoin: "round",
          }}
        >
          0%
        </text>

        {/* Direction labels — heavy black weight outside the outer ring. */}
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
              style={{ letterSpacing: "0.05em" }}
              opacity={isCardinal ? 1 : isIntercardinal ? 0.8 : 0.5}
            >
              {dir}
            </text>
          );
        })}

        {/* Centre readout — dominant direction + avg speed in black. */}
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          dominantBaseline="central"
          fill={INK_HEAVY}
          className="text-[12px] font-bold tracking-widest"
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
          opacity={0.7}
        >
          {dominant.avgSpeed} KT
        </text>
      </svg>
    </div>
  );
}
