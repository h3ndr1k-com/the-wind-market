/**
 * Choose a fixed discovery page from an already-ranked candidate pool.
 * Membership is wind / climatology rank. Cached fares hydrate the chip;
 * they must not jump a weaker destination ahead of a stronger uncached one.
 */
export function selectFixedDeals<T>(
  candidates: readonly T[],
  limit: number,
): T[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  return candidates.slice(0, safeLimit);
}
