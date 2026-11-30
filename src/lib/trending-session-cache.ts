// Client-only helpers for homepage Trending last-good in sessionStorage.
// Soft-nav to `/` re-runs SSR; a cold serverless instance can briefly return
// []. Keep the last non-empty row so the user still sees spots from earlier
// in the session (AGENTS.md: sessionStorage for back-navigation).

import type { TrendingLiveCard } from "@/lib/trending-rank";

export const TRENDING_SESSION_STORAGE_KEY = "twm:trending-today-v1";

interface StoredTrending {
  day: string;
  cards: TrendingLiveCard[];
}

function utcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function isCard(value: unknown): value is TrendingLiveCard {
  if (!value || typeof value !== "object") return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.spotId === "string" &&
    typeof c.destinationId === "string" &&
    typeof c.name === "string" &&
    typeof c.avgWindSpeedKts === "number"
  );
}

export function readSessionTrendingCards(
  today: Date = new Date(),
): TrendingLiveCard[] | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(TRENDING_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTrending;
    if (!parsed || parsed.day !== utcDayKey(today)) return null;
    if (!Array.isArray(parsed.cards) || parsed.cards.length === 0) return null;
    if (!parsed.cards.every(isCard)) return null;
    return parsed.cards;
  } catch {
    return null;
  }
}

export function writeSessionTrendingCards(
  cards: TrendingLiveCard[],
  today: Date = new Date(),
): void {
  if (typeof sessionStorage === "undefined") return;
  if (cards.length === 0) return;
  try {
    const payload: StoredTrending = {
      day: utcDayKey(today),
      cards,
    };
    sessionStorage.setItem(
      TRENDING_SESSION_STORAGE_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // Quota / private mode — ignore.
  }
}

/** Prefer a non-empty SSR list; else today's session last-good. */
export function resolveTrendingDisplayCards(
  ssrCards: TrendingLiveCard[],
  today: Date = new Date(),
): TrendingLiveCard[] {
  if (ssrCards.length > 0) return ssrCards;
  return readSessionTrendingCards(today) ?? ssrCards;
}
