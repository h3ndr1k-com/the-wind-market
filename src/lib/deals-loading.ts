export interface InitialDealsLoadState {
  windLoading: boolean;
  hasOrigin: boolean;
  priceCandidatesReady: boolean;
}

/**
 * The full-page loader covers only the work required to construct the result
 * pool. Fare confirmation is progressive: each card appears when its own real
 * price arrives, while remaining searches continue below the results.
 */
export function shouldBlockInitialDeals(state: InitialDealsLoadState): boolean {
  if (state.windLoading) return true;
  if (!state.hasOrigin) return false;
  return !state.priceCandidatesReady;
}

/** Determinate progress for wind ranking + fare-candidate preparation. */
export function initialDealsLoadProgress(state: InitialDealsLoadState): number {
  if (state.windLoading) return 0.1;
  if (!state.hasOrigin || state.priceCandidatesReady) return 1;
  return 0.7;
}

export interface WindExhaustedState {
  /** Cards actually rendered on the page. */
  shown: number;
  /** Wind-ranked pool size before flight filters (price/duration caps). */
  poolSize: number;
  pageLimit: number;
  hasMore: boolean;
  showLoader: boolean;
}

/**
 * End-of-list "no more wind" card: pool exhausted, wind-ranked results fall
 * short of a full page, and every wind result is already on screen (so we are
 * not mistaking missing fares for missing wind).
 */
export function shouldShowWindExhausted(state: WindExhaustedState): boolean {
  if (state.showLoader) return false;
  if (state.hasMore) return false;
  if (state.shown <= 0) return false;
  if (state.poolSize >= state.pageLimit) return false;
  return state.shown >= state.poolSize;
}
