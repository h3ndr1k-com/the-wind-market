/**
 * Choose a fixed discovery page from an already-ranked candidate pool.
 * Cached real fares backfill provider gaps; live refresh results are never an
 * input. Relative order within the cached and fallback groups is preserved.
 */
export function selectFixedDeals<T>(
  candidates: readonly T[],
  hasCachedFare: (candidate: T) => boolean,
  limit: number,
): T[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  const cached = candidates.filter(hasCachedFare);
  if (cached.length >= safeLimit) return cached.slice(0, safeLimit);
  const misses = candidates.filter((candidate) => !hasCachedFare(candidate));
  return [...cached, ...misses].slice(0, safeLimit);
}
