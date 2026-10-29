import {
  compareDealMetrics,
  sortRowsByDisplayedWindValue,
  type DealSortMetrics,
  type DealSortMode,
} from "@/lib/deal-sort";

/** Rows that expose a destination id (DealsClient ranked destination shape). */
export type DealDestinationRow = {
  destination: { id: string };
};

/**
 * Order the visible cohort by the same Wind Value the cards display.
 * Best Value always re-sorts; other modes keep the ranked list order.
 */
export function orderVisibleDealRows<T extends DealDestinationRow>(input: {
  cohortRows: readonly T[];
  sortMode: DealSortMode;
  rankedOrder: readonly T[];
  metrics: (row: T) => DealSortMetrics;
  pageSize: number;
}): T[] {
  const limit = Math.max(0, Math.floor(input.pageSize));
  if (input.cohortRows.length === 0 || limit === 0) return [];

  let ordered: T[];
  if (input.sortMode === "windValue") {
    ordered = sortRowsByDisplayedWindValue(input.cohortRows, input.metrics);
  } else {
    const rank = new Map(
      input.rankedOrder.map((row, index) => [row.destination.id, index]),
    );
    ordered = [...input.cohortRows].sort(
      (a, b) =>
        (rank.get(a.destination.id) ?? 9999) -
        (rank.get(b.destination.id) ?? 9999),
    );
  }
  return ordered.slice(0, limit);
}

/** True when displayed Wind Value (one decimal) is non-increasing down the list. */
export function isMonotonicByDisplayedWindValue(
  scores: readonly number[],
): boolean {
  for (let i = 1; i < scores.length; i++) {
    const prev = scores[i - 1]!;
    const next = scores[i]!;
    if (!Number.isFinite(prev) || !Number.isFinite(next)) return false;
    if (prev + 1e-9 < next) return false;
  }
  return true;
}

export function compareDealMetricsForMode(
  mode: DealSortMode,
  a: DealSortMetrics,
  b: DealSortMetrics,
): number {
  return compareDealMetrics(mode, a, b);
}
