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
