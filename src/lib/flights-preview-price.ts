import type { FlightPrice } from "@/types";

/**
 * Prefer a live quote only when it matches the trip currency; otherwise keep the
 * card handoff so CAD never flickers to USD while a mismatched live fetch lands.
 */
export function pickFlightsPreviewPrice(
  live: FlightPrice | null,
  quoted: FlightPrice | null,
  expectedCurrency: string,
): FlightPrice | null {
  const expected = expectedCurrency.trim().toUpperCase();
  if (live && live.currency.trim().toUpperCase() === expected) return live;
  if (quoted) return quoted;
  return live;
}

/**
 * A card-handed quote checked within this window is shown on Check flight as-is
 * (same number as the card, no second provider spend). Older handoffs are
 * re-quoted live.
 */
export const HANDOFF_FRESH_MS = 60 * 60 * 1000;

/** Differences at or below this share are rounding/FX noise, not a fare change. */
const FARE_CHANGE_MIN_SHARE = 0.02;

/**
 * The card's amount when the fare Check flight shows moved meaningfully away
 * from it (same currency only), so the page can say so instead of silently
 * showing a different number. Null when there is nothing to tell.
 */
export function fareChangedFromCard(
  shown: FlightPrice | null,
  quoted: FlightPrice | null,
): number | null {
  if (!shown || !quoted || shown === quoted) return null;
  if (shown.currency.trim().toUpperCase() !== quoted.currency.trim().toUpperCase()) {
    return null;
  }
  const now = Number(shown.amount);
  const was = Number(quoted.amount);
  if (!Number.isFinite(now) || !Number.isFinite(was) || was <= 0) return null;
  return Math.abs(now - was) / was > FARE_CHANGE_MIN_SHARE ? was : null;
}

/** `airports=AAA,BBB` from the card → unique IATA codes (invalid entries dropped). */
export function parseAirportsParam(value: string | null): string[] {
  if (!value) return [];
  const out: string[] = [];
  for (const raw of value.split(",")) {
    const code = raw.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(code) && !out.includes(code)) out.push(code);
  }
  return out;
}
