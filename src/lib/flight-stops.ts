/**
 * Honest stop-count labels for deal cards and flight UI.
 * Stops = segments − 1 on a Duffel/Travelpayouts slice (0 = nonstop).
 */

export function stopWord(n: number): string {
  return `${n} stop${n === 1 ? "" : "s"}`;
}

/**
 * Compact label from per-leg stop counts.
 * - One-way / unknown return: "Nonstop" | "1 stop" | "2 stops"
 * - Both legs nonstop: "Nonstop"
 * - Mixed / multi-leg: "1 stop out · 2 stops return" (omits unknown legs)
 * Returns null when nothing is known.
 */
export function formatStopsLabel(
  outboundStops: number | undefined,
  returnStops: number | undefined,
): string | null {
  if (outboundStops == null && returnStops == null) return null;
  if (outboundStops === 0 && (returnStops === 0 || returnStops == null)) {
    return "Nonstop";
  }
  // One-way (or return unknown): plain "1 stop" / "2 stops", not "N stops out".
  if (returnStops == null && outboundStops != null) {
    return stopWord(outboundStops);
  }
  if (outboundStops == null && returnStops != null) {
    return `${stopWord(returnStops)} return`;
  }
  const parts: string[] = [];
  if (outboundStops != null) {
    parts.push(
      outboundStops === 0 ? "Nonstop out" : `${stopWord(outboundStops)} out`,
    );
  }
  if (returnStops != null) {
    parts.push(
      returnStops === 0 ? "Nonstop return" : `${stopWord(returnStops)} return`,
    );
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Worst-leg stop count for ranking (null when neither leg is known). */
export function worstStops(
  outboundStops: number | null | undefined,
  returnStops: number | null | undefined,
): number | null {
  const known = [outboundStops, returnStops].filter(
    (n): n is number => n != null && Number.isFinite(n) && n >= 0,
  );
  if (known.length === 0) return null;
  return Math.max(...known);
}

/**
 * Deal-card Flight box: Nonstop / 1 stop / 2 stops from the worse leg.
 * Per-leg detail stays on Check flight via formatStopsLabel.
 */
export function formatCardStopsLabel(
  outboundStops: number | null | undefined,
  returnStops: number | null | undefined,
): string | null {
  const n = worstStops(outboundStops, returnStops);
  if (n == null) return null;
  if (n === 0) return "Nonstop";
  return stopWord(n);
}
