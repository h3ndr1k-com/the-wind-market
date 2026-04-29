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

// Fixed kite-size → wind-bracket mapping. Locks each gear size to one
// color across the entire app — so a "10m" kite reads purple in the
// quiver recommendation AND on every hour of the 14-day forecast where
// 10m is recommended, never flipping color based on the hour's actual
// wind. Per Hendrik's mental model: "10m guide is purple, used at 20-30".
//
// Keys match the strings returned by recommendKiteSize() in scoring.ts;
// keep these in sync if either side changes its labels. Sizes ordered
// big→small inside each sport so future readers can scan the curve.
const KITE_SIZE_BRACKET_INDEX: Record<string, number> = {
  // Kite (kts ranges from recommendKiteSize)
  "17m+": 0,  // <10
  "14m": 1,   // 10–15
  "12m": 2,   // 15–20
  "10m": 3,   // 20–30
  "9m": 3,    // 20–30 (sequential to 10m)
  "7m": 4,    // 30+

  // Wing
  "7m+ wing": 0,
  "6m wing": 1,
  "5m wing": 2,
  "4m wing": 3,
  "3.5m wing": 4,

  // Windsurf
  "8.5m+ sail": 0,
  "7.5m sail": 1,
  "6.5m sail": 2,
  "5.5m sail": 3,
  "4.7m sail": 3,
  "4.2m sail": 4,
};

export function bracketForKiteSize(sizeStr: string): WindBracket | null {
  const idx = KITE_SIZE_BRACKET_INDEX[sizeStr];
  return idx != null ? WIND_BRACKETS[idx] : null;
}

// Numeric variant — for user-quiver sizes (e.g. 9.5m, 11m) that don't
// match the canonical strings above. Thresholds chosen so the standard
// sizes land in the same bracket as the string map: 10m → 20–30 (purple),
// 12m → 15–20 (blue), etc. Small kites trend red, big kites trend gray.
export function bracketForKiteSizeM(
  sizeM: number,
  sport: "kite" | "wing" | "windsurf" = "kite",
): WindBracket {
  if (sport === "kite") {
    if (sizeM <= 7.5) return WIND_BRACKETS[4]; // 30+
    if (sizeM <= 10.5) return WIND_BRACKETS[3]; // 20–30 (covers 8m, 9m, 10m)
    if (sizeM <= 13) return WIND_BRACKETS[2]; // 15–20 (covers 11m, 12m)
    if (sizeM <= 16) return WIND_BRACKETS[1]; // 10–15 (covers 14m, 15m)
    return WIND_BRACKETS[0]; // <10 (17m+)
  }
  if (sport === "wing") {
    if (sizeM <= 3.75) return WIND_BRACKETS[4];
    if (sizeM <= 4.5) return WIND_BRACKETS[3];
    if (sizeM <= 5.5) return WIND_BRACKETS[2];
    if (sizeM <= 6.5) return WIND_BRACKETS[1];
    return WIND_BRACKETS[0];
  }
  // windsurf
  if (sizeM <= 4.4) return WIND_BRACKETS[4];
  if (sizeM <= 5.8) return WIND_BRACKETS[3];
  if (sizeM <= 7) return WIND_BRACKETS[2];
  if (sizeM <= 8) return WIND_BRACKETS[1];
  return WIND_BRACKETS[0];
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
