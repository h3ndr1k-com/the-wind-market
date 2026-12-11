import { shouldBlockDealsOnLivePrices } from "./search-accuracy";

export interface InitialDealsLoadState {
  windLoading: boolean;
  hasOrigin: boolean;
  priceCandidatesReady: boolean;
  /**
   * True once the visible cohort has a fare or the quiet live pass finished.
   * Progress only — first paint does not wait on this.
   */
  visiblePricesSettled: boolean;
}

/**
 * Whether the visible cohort already has a fare to show (cache hit) or the
 * quiet live refresh finished. Used for progress metrics. It must NOT gate
 * first paint — labeled estimates cover blanks while Duffel hydrates.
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
 * Full-page loader covers wind ranking and candidate selection only.
 * Live Duffel is O(visible cards) and must not hold Worldwide / far-date
 * searches. Blank chips are illegal; the card shows a labeled estimate instead.
 */
export function shouldBlockInitialDeals(state: InitialDealsLoadState): boolean {
  if (state.windLoading) return true;
  if (!state.hasOrigin) return false;
  if (!state.priceCandidatesReady) return true;
  return shouldBlockDealsOnLivePrices() && !state.visiblePricesSettled;
}

/** Determinate progress for wind ranking → candidate prep. Prices hydrate after reveal. */
export function initialDealsLoadProgress(state: InitialDealsLoadState): number {
  if (state.windLoading) return 0.1;
  if (!state.hasOrigin) return 1;
  if (!state.priceCandidatesReady) return 0.7;
  if (!state.visiblePricesSettled) return 0.9;
  return 1;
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

export interface WindPriceFallbackState {
  hasOrigin: boolean;
  priceSearchExhausted: boolean;
  visibleCount: number;
  filteredCount: number;
  /** Destinations already removed because every airport had no bookable fare. */
  hiddenNoFareCount: number;
}

/**
 * Wind-only cards when live prices never arrived. Not when the search
 * finished and quoted fares were "no flights": those stay off the list,
 * otherwise unquoted spots replace the empty-fares message.
 */
export function shouldShowWindPriceFallback(state: WindPriceFallbackState): boolean {
  if (!state.hasOrigin) return false;
  if (!state.priceSearchExhausted) return false;
  if (state.visibleCount !== 0) return false;
  if (state.filteredCount === 0) return false;
  if (state.hiddenNoFareCount > 0) return false;
  return true;
}
