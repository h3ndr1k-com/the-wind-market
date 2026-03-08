const CARDINALS = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

export function degreesToCardinal(deg: number): string {
  const index = Math.round(((deg % 360) + 360) % 360 / 22.5) % 16;
  return CARDINALS[index];
}

export function haversineDistance(
  lat1: number, lon1: number,
  lat2: number, lon2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function toRad(deg: number): number {
  return deg * (Math.PI / 180);
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatDateRange(from: Date, to: Date): string {
  const fromStr = from.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const toStr = to.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const year = to.getFullYear();
  return `${fromStr} – ${toStr}, ${year}`;
}

export function daysBetween(from: Date, to: Date): number {
  return Math.ceil((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24)) + 1;
}

export function windQualityLabel(speedKts: number): string {
  if (speedKts < 8) return "Too light";
  if (speedKts < 12) return "Light";
  if (speedKts < 20) return "Good";
  if (speedKts < 30) return "Strong";
  return "Extreme";
}

export function windQualityColor(speedKts: number): string {
  if (speedKts < 8) return "text-slate-400";
  if (speedKts < 12) return "text-sky-500";
  if (speedKts < 20) return "text-emerald-500";
  if (speedKts < 30) return "text-amber-500";
  return "text-red-500";
}

export function windQualityBg(speedKts: number): string {
  if (speedKts < 8) return "bg-slate-100 text-slate-600";
  if (speedKts < 12) return "bg-sky-100 text-sky-700";
  if (speedKts < 20) return "bg-emerald-100 text-emerald-700";
  if (speedKts < 30) return "bg-amber-100 text-amber-700";
  return "bg-red-100 text-red-700";
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// --- ROI value utilities ---

import type { ValueLabel } from "@/types";

export function getValueLabel(roiScore: number): ValueLabel {
  if (roiScore >= 75) return "Best value";
  if (roiScore >= 55) return "Great value";
  if (roiScore >= 35) return "Good value";
  return "Premium";
}

export function valueLabelBg(label: ValueLabel): string {
  switch (label) {
    case "Best value": return "bg-emerald-100 text-emerald-700";
    case "Great value": return "bg-kite-100 text-kite-700";
    case "Good value": return "bg-sky-100 text-sky-700";
    case "Premium": return "bg-amber-100 text-amber-700";
    case "No flights": return "bg-slate-100 text-slate-500";
  }
}

/**
 * Compute ROI score blending wind quality, flight value, and proximity.
 * flightValueScore: 0-100, higher = cheaper flights relative to the cohort.
 */
export function computeRoiScore(
  windScore: number,
  flightValueScore: number,
  proximityScore: number
): number {
  return Math.round(
    windScore * 0.45 + flightValueScore * 0.35 + proximityScore * 0.20
  );
}

/**
 * Normalize flight prices within a set to a 0-100 score.
 * Cheapest = 100, most expensive = 0. Spots without prices get 50 (neutral).
 */
export function normalizeFlightPrices(prices: (number | undefined)[]): number[] {
  const valid = prices.filter((p): p is number => p !== undefined);
  if (valid.length === 0) return prices.map(() => 50);

  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const range = max - min;

  return prices.map((p) => {
    if (p === undefined) return 50;
    if (range === 0) return 80; // all same price = good value
    return Math.round(100 - ((p - min) / range) * 100);
  });
}
