export interface InitialDealsLoadState {
  windLoading: boolean;
  hasOrigin: boolean;
  priceCandidatesReady: boolean;
  /**
   * True once the fixed visible cohort has finished its live price pass
   * (hits and honest misses alike). Without an origin there is nothing to
   * wait for, so callers should pass true.
   */
  visiblePricesSettled: boolean;
}

/**
 * Warm path (every fixed card already has a discovery fare) can reveal
 * while quiet refresh continues. Cold path waits for the live pass so we
 * never paint a full page of blank price chips.
 */
export function visiblePricesReady(input: {
  hasOrigin: boolean;
  fixedSelectionReady: boolean;
  selectedRouteCount: number;
  allSelectedHaveFares: boolean;
  refreshSettled: boolean;
}): boolean {
  if (!input.hasOrigin || !input.fixedSelectionReady || input.selectedRouteCount === 0) {
    return true;
  }
  return input.allSelectedHaveFares || input.refreshSettled;
}

/**
 * The full-page loader covers wind ranking, fare-candidate selection, AND the
 * first live price pass for the fixed visible cohort. Cards must not appear
 * with blank fares on a cold cache — that is the promotion reliability bar.
 */
export function shouldBlockInitialDeals(state: InitialDealsLoadState): boolean {
  if (state.windLoading) return true;
  if (!state.hasOrigin) return false;
  if (!state.priceCandidatesReady) return true;
  return !state.visiblePricesSettled;
}

/** Determinate progress for wind ranking → candidate prep → price settle. */
export function initialDealsLoadProgress(state: InitialDealsLoadState): number {
  if (state.windLoading) return 0.1;
  if (!state.hasOrigin) return 1;
  if (!state.priceCandidatesReady) return 0.7;
  if (!state.visiblePricesSettled) return 0.85;
  return 1;
}
