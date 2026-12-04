import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { Rider, SkillLevel } from "@/types";
import {
  authUnconfiguredResponse,
  isSupabaseConfigured,
} from "@/lib/supabase/configured";
import { logServerError } from "@/lib/api-errors";
import { anonSupabaseClient, PUBLIC_FEED_CACHE_CONTROL } from "@/lib/public-feed";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const RIDER_LIMIT = 60;
const COMPACT_RIDER_LIMIT = 12;
const ACTIVITY_SCAN_LIMIT = 500;
const RECENT_SPOTS_PER_RIDER = 3;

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

interface ProfileRow {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  skill_level: string | null;
  home_base: string | null;
  bio: string | null;
}

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();

  const compact = request.nextUrl.searchParams.get("compact") === "1";
  const supabase = makeClient(request);
  const riderLimit = compact ? COMPACT_RIDER_LIMIT : RIDER_LIMIT;

  // Compact sidebar cards only need identity fields — skip the heavy
  // review/trip fan-in that powers stats + recent spots on the full list.
  if (compact) {
    // Public identity fields, identical for every visitor → anon + CDN cache.
    const profilesRes = await anonSupabaseClient()
      .from("public_profiles")
      .select("user_id, display_name, avatar_url, skill_level, home_base, bio")
      .limit(riderLimit);

    if (profilesRes.error) {
      return NextResponse.json({ error: logServerError("community/riders", profilesRes.error) }, { status: 500 });
    }

    const riders: Rider[] = ((profilesRes.data ?? []) as ProfileRow[]).map((p) => ({
      userId: p.user_id,
      displayName: p.display_name,
      avatarUrl: p.avatar_url,
      skillLevel: (p.skill_level as SkillLevel | null) ?? null,
      homeBase: p.home_base,
      bio: p.bio,
      reviewCount: 0,
      upcomingTripCount: 0,
      recentSpotIds: [],
    }));

    riders.sort((a, b) => (a.displayName ?? "").localeCompare(b.displayName ?? ""));
    return NextResponse.json(
      { data: riders },
      { headers: { "Cache-Control": PUBLIC_FEED_CACHE_CONTROL } },
    );
  }

  // The view is already filtered to onboarded users (display_name +
  // completed_at set). Aggregation happens here rather than in SQL because the
  // anon key can't run RPCs we haven't defined and the scan is capped small.
  const [profilesRes, reviewsRes, tripsRes] = await Promise.all([
    supabase
      .from("public_profiles")
      .select("user_id, display_name, avatar_url, skill_level, home_base, bio")
      .limit(riderLimit),
    supabase
      .from("spot_reviews")
      .select("user_id, spot_id, created_at")
      .eq("reported", false)
      .order("created_at", { ascending: false })
      .limit(ACTIVITY_SCAN_LIMIT),
    supabase
      .from("user_trips")
      .select("user_id, spot_id, date_end")
      .eq("visibility", "public")
      .gte("date_end", new Date().toISOString().slice(0, 10))
      .limit(ACTIVITY_SCAN_LIMIT),
  ]);

  if (profilesRes.error) {
    return NextResponse.json({ error: logServerError("community/riders", profilesRes.error) }, { status: 500 });
  }

  const reviews = reviewsRes.data ?? [];
  const trips = tripsRes.data ?? [];

  const riders: Rider[] = ((profilesRes.data ?? []) as ProfileRow[]).map((p) => {
    const myReviews = reviews.filter((r) => r.user_id === p.user_id);
    const myTrips = trips.filter((t) => t.user_id === p.user_id);
    const recentSpotIds = Array.from(
      new Set([...myReviews.map((r) => r.spot_id), ...myTrips.map((t) => t.spot_id)]),
    ).slice(0, RECENT_SPOTS_PER_RIDER);
    return {
      userId: p.user_id,
      displayName: p.display_name,
      avatarUrl: p.avatar_url,
      skillLevel: (p.skill_level as SkillLevel | null) ?? null,
      homeBase: p.home_base,
      bio: p.bio,
      reviewCount: myReviews.length,
      upcomingTripCount: myTrips.length,
      recentSpotIds,
    };
  });

  // Most active first; ties broken alphabetically so the order is stable.
  riders.sort(
    (a, b) =>
      b.reviewCount + b.upcomingTripCount - (a.reviewCount + a.upcomingTripCount) ||
      (a.displayName ?? "").localeCompare(b.displayName ?? ""),
  );

  return NextResponse.json({ data: riders });
}
