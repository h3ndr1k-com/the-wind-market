import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { z } from "zod";
import { resolveSpotId, spotIdsFor } from "@/lib/spot-aliases";
import { reviewFromRow } from "@/lib/community-mappers";
import {
  authUnconfiguredResponse,
  isSupabaseConfigured,
} from "@/lib/supabase/configured";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logServerError } from "@/lib/api-errors";
import { anonSupabaseClient, PUBLIC_FEED_CACHE_CONTROL } from "@/lib/public-feed";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const RECENT_LIMIT = 20;
const SPOT_LIMIT = 50;

function makeClient(request: NextRequest) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll() {},
      },
    },
  );
}

const REVIEW_SELECT =
  "id, user_id, spot_id, rating, visit_date, title, body, avg_wind_kts, wind_direction, gusty, water_condition, helpful_count, reported, created_at";

interface RawReview {
  id: string;
  user_id: string;
  spot_id: string;
  rating: number;
  visit_date: string;
  title: string;
  body: string;
  avg_wind_kts: number | string | null;
  wind_direction: string | null;
  gusty: boolean | null;
  water_condition: string | null;
  helpful_count: number;
  reported: boolean;
  created_at: string;
}

interface PublicProfileRow {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  skill_level: string | null;
  home_base: string | null;
  bio: string | null;
}

async function attachProfiles(supabase: SupabaseClient, rows: RawReview[]) {
  if (!rows.length) return [];
  const userIds = Array.from(new Set(rows.map((r) => r.user_id)));
  const { data: profiles } = await supabase
    .from("public_profiles")
    .select("user_id, display_name, avatar_url, skill_level, home_base, bio")
    .in("user_id", userIds);
  const byUser = new Map<string, PublicProfileRow>();
  for (const p of (profiles ?? []) as PublicProfileRow[]) {
    byUser.set(p.user_id, p);
  }
  return rows.map((r) => reviewFromRow({ ...r, public_profiles: byUser.get(r.user_id) ?? null }));
}

const GetQuery = z
  .object({
    spotId: z.string().min(1).optional(),
    recent: z.literal("1").optional(),
  })
  .refine(
    (q) => !!(q.spotId || q.recent),
    "missing query: spotId or recent required",
  );

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const url = new URL(request.url);
  const parsed = GetQuery.safeParse({
    spotId: url.searchParams.get("spotId") ?? undefined,
    recent: url.searchParams.get("recent") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid_query" }, { status: 400 });
  }
  const { spotId } = parsed.data;

  const supabase = makeClient(request);

  if (spotId) {
    const { data, error } = await supabase
      .from("spot_reviews")
      .select(REVIEW_SELECT)
      .in("spot_id", spotIdsFor(spotId))
      .eq("reported", false)
      .order("created_at", { ascending: false })
      .limit(SPOT_LIMIT);
    if (error) {
      return NextResponse.json({ error: logServerError("community/reviews", error) }, { status: 500 });
    }
    return NextResponse.json({ data: await attachProfiles(supabase, (data ?? []) as RawReview[]) });
  }

  // recent: public and identical for every visitor → anon + CDN cache.
  const pub = anonSupabaseClient();
  const { data, error } = await pub
    .from("spot_reviews")
    .select(REVIEW_SELECT)
    .eq("reported", false)
    .order("created_at", { ascending: false })
    .limit(RECENT_LIMIT);
  if (error) {
    return NextResponse.json({ error: logServerError("community/reviews", error) }, { status: 500 });
  }
  return NextResponse.json(
    { data: await attachProfiles(pub, (data ?? []) as RawReview[]) },
    { headers: { "Cache-Control": PUBLIC_FEED_CACHE_CONTROL } },
  );
}

const PostBody = z.object({
  spot_id: z.string().min(1).max(100),
  rating: z.number().int().min(1).max(5),
  visit_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(5).max(100),
  body: z.string().min(20).max(2000),
  avg_wind_kts: z.number().min(0).max(60).nullable().optional(),
  wind_direction: z.enum(["N", "NE", "E", "SE", "S", "SW", "W", "NW"]).nullable().optional(),
  gusty: z.boolean().nullable().optional(),
  water_condition: z.enum(["flat", "wave", "chop"]).nullable().optional(),
});

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = PostBody.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid_body" }, { status: 400 });
  }

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // The unique index (user_id, spot_id) can't see a review stored under a
  // retired id of the same spot, so check every id of the spot first.
  const { data: existing, error: existingError } = await supabase
    .from("spot_reviews")
    .select("id")
    .eq("user_id", user.id)
    .in("spot_id", spotIdsFor(parsed.data.spot_id))
    .limit(1);
  if (existingError) {
    return NextResponse.json({ error: logServerError("community/reviews", existingError) }, { status: 500 });
  }
  if (existing && existing.length > 0) {
    return NextResponse.json({ error: "you already reviewed this spot" }, { status: 409 });
  }

  const row = {
    user_id: user.id,
    spot_id: resolveSpotId(parsed.data.spot_id),
    rating: parsed.data.rating,
    visit_date: parsed.data.visit_date,
    title: parsed.data.title,
    body: parsed.data.body,
    avg_wind_kts: parsed.data.avg_wind_kts ?? null,
    wind_direction: parsed.data.wind_direction ?? null,
    gusty: parsed.data.gusty ?? null,
    water_condition: parsed.data.water_condition ?? null,
  };

  const { data, error } = await supabase
    .from("spot_reviews")
    .insert(row)
    .select(REVIEW_SELECT)
    .single();

  if (error) {
    // Unique-violation = one review per (user, spot) from spot_reviews_one_per_user_spot.
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "you already reviewed this spot" },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: logServerError("community/reviews", error) }, { status: 500 });
  }
  const [review] = await attachProfiles(supabase, [data as RawReview]);
  return NextResponse.json({ data: review }, { status: 201 });
}
