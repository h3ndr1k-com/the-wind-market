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
 *
 * With `pageStride`, `cohortRows` is treated as append-only pages (the first
 * `pageStride` rows are page one, the next `pageStride` page two, …) and each
 * page is ordered on its own. Cards revealed by Load more then land below the
 * cards already on screen instead of being interleaved among them, so the
 * reader's place in the list does not move. Within a page, cards still
 * re-sort as fares arrive.
 */
export function orderVisibleDealRows<T extends DealDestinationRow>(input: {
  cohortRows: readonly T[];
  sortMode: DealSortMode;
  rankedOrder: readonly T[];
  metrics: (row: T) => DealSortMetrics;
  pageSize: number;
  pageStride?: number;
}): T[] {
  const limit = Math.max(0, Math.floor(input.pageSize));
  if (input.cohortRows.length === 0 || limit === 0) return [];

  const rank =
    input.sortMode === "windValue"
      ? null
      : new Map(
          input.rankedOrder.map((row, index) => [row.destination.id, index]),
        );
  const orderRows = (rows: readonly T[]): T[] =>
    rank
      ? [...rows].sort(
          (a, b) =>
            (rank.get(a.destination.id) ?? 9999) -
            (rank.get(b.destination.id) ?? 9999),
        )
      : sortRowsByDisplayedWindValue(rows, input.metrics);

  const stride =
    input.pageStride != null && Number.isFinite(input.pageStride)
      ? Math.floor(input.pageStride)
      : 0;
  if (stride < 1) return orderRows(input.cohortRows).slice(0, limit);

  const ordered: T[] = [];
  for (let start = 0; start < input.cohortRows.length; start += stride) {
    ordered.push(...orderRows(input.cohortRows.slice(start, start + stride)));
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
