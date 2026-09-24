// Persisted live Trending cards (Supabase trending_snapshot).
// Reads are public (RLS select). Writes use the service role from the
// refresh-trending job. Missing env → empty (zero-config / CI).

import { z } from "zod";
import type { SportMode } from "@/components/providers/sport-mode-provider";
import type { TrendingLiveCard } from "@/lib/trending-rank";
import { TRENDING_HOLD_MS } from "@/lib/trending-window";

export const TRENDING_SNAPSHOT_TABLE = "trending_snapshot";
export const TRENDING_SPORTS: SportMode[] = ["kite", "wing", "windsurf"];

const CardSchema = z.object({
  spotId: z.string().min(1),
  destinationId: z.string().min(1),
  name: z.string().min(1),
  country: z.string().min(1),
  skillLevels: z.array(z.string()),
  conditions: z.array(z.string()),
  windValueStars: z.number(),
  avgWindSpeedKts: z.number(),
  minRideableKts: z.number().optional(),
  maxRideableKts: z.number().optional(),
  siblingNames: z.array(z.string()),
  nearestAirport: z.string().min(1),
  beginnerFriendly: z.boolean(),
  kiteableDays: z.number().int().nonnegative(),
});

export function parseTrendingCardsPayload(
  raw: unknown,
): TrendingLiveCard[] | null {
  const parsed = z.array(CardSchema).safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data.map((card) => ({
    ...card,
    minRideableKts: card.minRideableKts ?? card.avgWindSpeedKts,
    maxRideableKts: card.maxRideableKts ?? card.avgWindSpeedKts,
  })) as TrendingLiveCard[];
}

export function trendingHoldUntil(from: Date = new Date()): Date {
  return new Date(from.getTime() + TRENDING_HOLD_MS);
}

function hasPublicSupabase(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

function hasServiceSupabase(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

export async function getPersistedTrendingCards(
  sport: SportMode,
): Promise<{ cards: TrendingLiveCard[]; computedAt: number } | null> {
  if (!hasPublicSupabase()) return null;
  try {
    const { createServerClient } = await import("@/lib/supabase/server");
    const supabase = createServerClient();
    const { data, error } = await supabase
      .from(TRENDING_SNAPSHOT_TABLE)
      .select("cards, computed_at")
      .eq("sport", sport)
      .maybeSingle();
    if (error || !data) return null;
    const cards = parseTrendingCardsPayload(data.cards);
    if (!cards) return null;
    const computedAt = new Date(data.computed_at as string).getTime();
    if (Number.isNaN(computedAt)) return null;
    return { cards, computedAt };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[trending-store] read_exception sport=${sport} msg=${msg}`);
    return null;
  }
}

export async function upsertPersistedTrendingCards(
  sport: SportMode,
  cards: TrendingLiveCard[],
  computedAt: Date = new Date(),
): Promise<boolean> {
  if (cards.length === 0) return false;
  if (!hasServiceSupabase()) return false;
  try {
    const { createServiceClient } = await import("@/lib/supabase/server");
    const supabase = createServiceClient();
    const { error } = await supabase.from(TRENDING_SNAPSHOT_TABLE).upsert(
      {
        sport,
        cards,
        computed_at: computedAt.toISOString(),
        valid_until: trendingHoldUntil(computedAt).toISOString(),
      },
      { onConflict: "sport" },
    );
    if (error) {
      console.warn(
        `[trending-store] upsert_error sport=${sport} msg=${error.message}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(`[trending-store] upsert_exception sport=${sport} msg=${msg}`);
    return false;
  }
}
