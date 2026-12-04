export type FavoritesView = "journal" | "skeleton" | "timeout" | "empty";

/**
 * useProfile paints the cached profile before auth resolves (`mounted`).
 * Show cached favorites at once; only the empty state waits for `mounted`,
 * so a slow session check never flashes a false "No favorites yet".
 */
export function favoritesView(mounted: boolean, timedOut: boolean, count: number): FavoritesView {
  if (count > 0) return "journal";
  if (!mounted) return timedOut ? "timeout" : "skeleton";
  return "empty";
}
