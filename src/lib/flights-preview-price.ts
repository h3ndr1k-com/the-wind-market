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
