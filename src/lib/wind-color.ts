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

// Hendrik's 2026-04-28 brand direction: blue is the main color, purple is
// the highlight accent (replacing the previous yellow). Grayscale for
// boring/marginal wind, blue for the most common rideable range, purple
// for strong-but-rideable, red for extremes. Reads as confident and
// instrument-like, not playful.
export const WIND_BRACKETS: WindBracket[] = [
  {
    label: "Under 10 kts",
    short: "<10",
    minKts: 0,
    maxKts: 10,
    bgClass: "bg-zinc-600",
    textClass: "text-zinc-500",
    hex: "#52525b", // zinc-600 — muted, "boring"
  },
  {
    label: "10–15 kts",
    short: "10–15",
    minKts: 10,
    maxKts: 15,
    bgClass: "bg-zinc-300 dark:bg-zinc-400",
    textClass: "text-zinc-400",
    hex: "#d4d4d8", // zinc-300 — soft gray, marginal
  },
  {
    label: "15–20 kts",
    short: "15–20",
    minKts: 15,
    maxKts: 20,
    bgClass: "bg-blue-500",
    textClass: "text-blue-500",
    hex: "#3b82f6", // blue-500 — the main "good wind" color
  },
  {
    label: "20–30 kts",
    short: "20–30",
    minKts: 20,
    maxKts: 30,
    bgClass: "bg-purple-500",
    textClass: "text-purple-500",
    hex: "#a855f7", // purple-500 — strong-wind accent
  },
  {
    label: "30+ kts",
    short: "30+",
    minKts: 30,
    maxKts: Infinity,
    bgClass: "bg-red-500",
    textClass: "text-red-500",
    hex: "#ef4444", // red-500 — extreme, "watch out"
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
