// Single source of truth for wind-speed → color across the entire app:
// the forecast grid, the wind rose, the Riding Time / Wind Distribution
// bars, per-kite rows, the kite-size badges, the wind-by-month chart, and
// the avg-wind quality chips. Every wind color in the UI resolves here so
// the visual language stays identical no matter where it's rendered.
//
// Brackets per Hendrik's 2026-04-28 spec: <10, 10–15, 15–20, 20–30, 30+.
//
// PALETTE — Windy.app's knots ramp (Hendrik's 2026-05-29 direction):
// the color scale kite surfers recognize on sight. Calm cyan → green
// (wind is happening) → lime → orange (solid kiting) → red (sending it /
// overpowered).
//
// THEME-AWARE: the fill + ink colors are CSS variables (`var(--wind-N)`,
// `var(--wind-ink-N)`) defined per theme in src/app/globals.css — brighter
// in dark mode so solid fills pop on the dark surface, deeper + more
// saturated in light mode so they pop on white. We use var() (not raw hex)
// so a single theme switch recolors every wind surface. Applied via inline
// `style`, which resolves CSS vars and sidesteps Tailwind class detection.

export interface WindBracket {
  label: string; // user-facing range label, e.g. "10–15 kts"
  short: string; // compact label for tight spaces, e.g. "10–15"
  quality: string; // wind-quality word, e.g. "Good"
  minKts: number; // inclusive
  maxKts: number; // exclusive (Infinity = open-ended)
  hex: string; // fill: rose petals, solid cells, bars, swatches (CSS var)
  fg: string; // readable text placed ON `hex` (theme-independent constant)
  chipInk: string; // readable saturated text for a soft pill chip (CSS var)
}

export const WIND_BRACKETS: WindBracket[] = [
  {
    label: "Under 10 kts",
    short: "<10",
    quality: "Too light",
    minKts: 0,
    maxKts: 10,
    hex: "var(--wind-1)", // cyan — calm, "nothing happening yet"
    fg: "#06303D",
    chipInk: "var(--wind-ink-1)",
  },
  {
    label: "10–15 kts",
    short: "10–15",
    quality: "Light",
    minKts: 10,
    maxKts: 15,
    hex: "var(--wind-2)", // green — wind is on, marginal on a big kite
    fg: "#04240F",
    chipInk: "var(--wind-ink-2)",
  },
  {
    label: "15–20 kts",
    short: "15–20",
    quality: "Good",
    minKts: 15,
    maxKts: 20,
    hex: "var(--wind-3)", // lime / yellow-green — building into the sweet spot
    fg: "#1B2400",
    chipInk: "var(--wind-ink-3)",
  },
  {
    label: "20–30 kts",
    short: "20–30",
    quality: "Strong",
    minKts: 20,
    maxKts: 30,
    hex: "var(--wind-4)", // orange — solid, powered kiting
    fg: "#3A1D00",
    chipInk: "var(--wind-ink-4)",
  },
  {
    label: "30+ kts",
    short: "30+",
    quality: "Extreme",
    minKts: 30,
    maxKts: Infinity,
    hex: "var(--wind-5)", // red — overpowered, "watch out"
    fg: "#FFFFFF",
    chipInk: "var(--wind-ink-5)",
  },
];

export function bracketForWind(windKts: number): WindBracket {
  return (
    WIND_BRACKETS.find((b) => windKts >= b.minKts && windKts < b.maxKts) ??
    WIND_BRACKETS[WIND_BRACKETS.length - 1]
  );
}

// --- Render helpers: one inline-style object per use case ----------------
// Consumers spread these into a `style={...}` prop so the exact Windy hex
// reaches the DOM with no Tailwind-class round-trip.

// Solid swatch / cell / badge: full-saturation fill + readable text on it.
export function windFillStyle(windKts: number): {
  backgroundColor: string;
  color: string;
} {
  const b = bracketForWind(windKts);
  return { backgroundColor: b.hex, color: b.fg };
}

// Gust cell: same hue, half-strength, so gusts read as an echo of the wind
// row without competing with it. color-mix (not hex+alpha) because the fill
// is a CSS var. Text inherits the surface color — the partial fill keeps it
// legible. ~50% lands clearly visible on both the dark and light surface.
export function windGustStyle(windKts: number): { backgroundColor: string } {
  return {
    backgroundColor: `color-mix(in srgb, ${bracketForWind(windKts).hex} 50%, transparent)`,
  };
}

// Soft pill chip (avg-wind badges): translucent tint + saturated ink. The
// tint is the fill mixed toward transparent; ink is the theme-aware --wind-ink.
export function windChipStyle(windKts: number): {
  backgroundColor: string;
  color: string;
} {
  const b = bracketForWind(windKts);
  return {
    backgroundColor: `color-mix(in srgb, ${b.hex} 18%, transparent)`,
    color: b.chipInk,
  };
}

// Saturated hue for icons / colored text driven via `style={{ color }}`
// or SVG `currentColor` (wind direction arrows, indicators).
export function windInkHex(windKts: number): string {
  return bracketForWind(windKts).hex;
}

// Wind-quality word for a speed ("Good", "Strong", …). Lives here so the
// label and the color always come from the same bracket boundaries.
export function windQualityLabel(windKts: number): string {
  return bracketForWind(windKts).quality;
}

// Distribution of an hourly forecast across the wind brackets. Used by the
// stacked Riding Time / Wind Distribution bar.
export interface WindDistribution {
  bracket: WindBracket;
  hours: number;
  pct: number; // 0–100, share of `total` (which is the caller's denominator)
}

// Fixed kite-size → wind-bracket mapping. Locks each gear size to one
// color across the entire app — so a "10m" kite reads orange in the
// quiver recommendation AND on every hour of the 14-day forecast where
// 10m is recommended, never flipping color based on the hour's actual
// wind. Per Hendrik's mental model: "10m guide is the strong-wind color,
// used at 20-30".
//
// Keys match the strings returned by recommendKiteSize() in scoring.ts;
// keep these in sync if either side changes its labels. Sizes ordered
// big→small inside each sport so future readers can scan the curve.
const KITE_SIZE_BRACKET_INDEX: Record<string, number> = {
  // Kite (kts ranges from recommendKiteSize)
  "17m+": 0, // <10 (pale blue)
  "14m": 1, // 10–15 (green)
  "12m": 2, // 15–20 (lime)
  "10m": 3, // 20–30 (orange)
  "9m": 3, // 20–30 (sequential to 10m)
  "7m": 4, // 30+ (red)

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
// sizes land in the same bracket as the string map: 10m → 20–30 (orange),
// 12m → 15–20 (lime), etc. Small kites trend red, big kites trend blue.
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
