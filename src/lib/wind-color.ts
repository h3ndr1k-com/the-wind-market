// Single source of truth for wind-speed → color mapping. Used by the
// Riding Time stacked bar, per-kite rows, and the wind rose so the visual
// language is consistent across the app.
//
// Brackets per Hendrik's 2026-04-28 spec: <10, 10–15, 15–20, 20–30, 30+.
// Color palette is stock Tailwind for now; will be replaced when the brand
// kit lands. Each bracket has both a Tailwind class (for bg/text/etc.) and
// a raw hex (for SVG fills like the wind rose).

export interface WindBracket {
  label: string;        // user-facing bracket label
  short: string;        // compact label for tight spaces
  minKts: number;       // inclusive
  maxKts: number;       // exclusive (Infinity = open-ended)
  bgClass: string;      // bg-* tailwind class
  textClass: string;    // text-* tailwind class
  hex: string;          // raw hex for SVG / inline styles
}

export const WIND_BRACKETS: WindBracket[] = [
  {
    label: "Under 10 kts",
    short: "<10",
    minKts: 0,
    maxKts: 10,
    bgClass: "bg-zinc-400 dark:bg-zinc-600",
    textClass: "text-zinc-500 dark:text-zinc-400",
    hex: "#a1a1aa", // zinc-400
  },
  {
    label: "10–15 kts",
    short: "10–15",
    minKts: 10,
    maxKts: 15,
    bgClass: "bg-cyan-400",
    textClass: "text-cyan-500",
    hex: "#22d3ee", // cyan-400
  },
  {
    label: "15–20 kts",
    short: "15–20",
    minKts: 15,
    maxKts: 20,
    bgClass: "bg-yellow-400",
    textClass: "text-yellow-500",
    hex: "#facc15", // yellow-400 — locked by Hendrik
  },
  {
    label: "20–30 kts",
    short: "20–30",
    minKts: 20,
    maxKts: 30,
    bgClass: "bg-orange-500",
    textClass: "text-orange-500",
    hex: "#f97316", // orange-500
  },
  {
    label: "30+ kts",
    short: "30+",
    minKts: 30,
    maxKts: Infinity,
    bgClass: "bg-red-500",
    textClass: "text-red-500",
    hex: "#ef4444", // red-500
  },
];

export function bracketForWind(windKts: number): WindBracket {
  return (
    WIND_BRACKETS.find((b) => windKts >= b.minKts && windKts < b.maxKts) ??
    WIND_BRACKETS[WIND_BRACKETS.length - 1]
  );
}

// Distribution of an hourly forecast across the wind brackets. Used by the
// stacked Riding Time bar.
export interface WindDistribution {
  bracket: WindBracket;
  hours: number;
  pct: number; // 0–100, share of `total` (which is the caller's denominator)
}

export function distributeByBracket(
  windsKts: number[],
): { distribution: WindDistribution[]; total: number } {
  const counts = WIND_BRACKETS.map(() => 0);
  for (const w of windsKts) {
    const idx = WIND_BRACKETS.findIndex((b) => w >= b.minKts && w < b.maxKts);
    if (idx >= 0) counts[idx]++;
  }
  const total = windsKts.length;
  const distribution = WIND_BRACKETS.map((bracket, i) => ({
    bracket,
    hours: counts[i],
    pct: total > 0 ? (counts[i] / total) * 100 : 0,
  }));
  return { distribution, total };
}
