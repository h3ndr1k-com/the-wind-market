export interface InitialDealsLoadState {
  windLoading: boolean;
  hasOrigin: boolean;
  targetCards: number;
  resolvedCards: number;
}

/**
 * Wind data determines the dated trip options, so it is the only requirement
 * for the first reveal. Fares continue to load on individual cards afterwards.
 * A slow or unavailable flight provider must never hide otherwise useful
 * travel dates behind a page-level progress bar.
 */
export function shouldBlockInitialDeals(state: InitialDealsLoadState): boolean {
  return state.windLoading;
}

/** Determinate progress for the initial wind + first-card fare gate. */
export function initialDealsLoadProgress(state: InitialDealsLoadState): number {
  if (state.windLoading) return 0.1;
  if (!state.hasOrigin || state.targetCards === 0) return 1;

  const fareProgress = Math.min(
    1,
    Math.max(0, state.resolvedCards / state.targetCards),
  );
  // Wind accounts for the first quarter, the visible cards' fares the rest.
  return Math.min(1, 0.25 + fareProgress * 0.75);
}
