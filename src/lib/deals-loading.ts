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
