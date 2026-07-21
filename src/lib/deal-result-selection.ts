export interface DealResultAvailability {
  id: string;
  ridePct: number;
  hasPrice: boolean;
}

/**
 * After pricing settles, keep only destinations that have a real fare and meet
 * the recommendation-quality floor. If the provider returned no fares at all,
 * preserve the input so the UI can still offer explicit fallback links.
 */
export function selectDisplayDealIds(
  rows: DealResultAvailability[],
  minimumRidePct: number,
  requirePrice = true,
): Set<string> {
  if (!requirePrice) return new Set(rows.map((row) => row.id));
  const priced = rows.filter((row) => row.hasPrice);
  if (priced.length === 0) return new Set(rows.map((row) => row.id));
  const strong = priced.filter((row) => row.ridePct >= minimumRidePct);
  return new Set((strong.length > 0 ? strong : priced).map((row) => row.id));
}
