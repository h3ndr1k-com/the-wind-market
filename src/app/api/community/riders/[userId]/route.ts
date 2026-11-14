import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { z } from "zod";
import { pickProfile, reviewFromRow, tripFromRow } from "@/lib/community-mappers";
import {
  authUnconfiguredResponse,
  isSupabaseConfigured,
} from "@/lib/supabase/configured";
import { logServerError } from "@/lib/api-errors";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const REVIEW_LIMIT = 100;
const TRIP_LIMIT = 100;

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
const TRIP_SELECT =
  "id, user_id, spot_id, destination_id, date_start, date_end, visibility, note, created_at";
const PROFILE_SELECT =
  "user_id, display_name, avatar_url, skill_level, home_base, bio";

const UserIdParam = z.string().uuid();

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ userId: string }> },
) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { userId } = await ctx.params;
  const parsed = UserIdParam.safeParse(userId);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_user_id" }, { status: 400 });
  }

  const supabase = makeClient(request);

  const [profileRes, reviewsRes, tripsRes] = await Promise.all([
    supabase
      .from("public_profiles")
      .select(PROFILE_SELECT)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("spot_reviews")
      .select(REVIEW_SELECT)
      .eq("user_id", userId)
      .eq("reported", false)
      .order("visit_date", { ascending: false })
      .limit(REVIEW_LIMIT),
    supabase
      .from("user_trips")
      .select(TRIP_SELECT)
      .eq("user_id", userId)
      // RLS already hides non-public rows from anon callers, but an authed
      // viewer would see their own private trips through the owner policy —
      // a public profile must only ever show public plans.
      .eq("visibility", "public")
      .order("date_start", { ascending: false })
      .limit(TRIP_LIMIT),
  ]);

  if (profileRes.error) {
    return NextResponse.json({ error: logServerError("community/rider", profileRes.error) }, { status: 500 });
  }
  const profileRow = profileRes.data;
  if (!profileRow) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const profile = pickProfile(profileRow);
  const reviews = (reviewsRes.data ?? []).map((r) =>
    reviewFromRow({ ...r, public_profiles: profileRow }),
  );
  const trips = (tripsRes.data ?? []).map((t) =>
    tripFromRow({ ...t, public_profiles: profileRow }),
  );

  return NextResponse.json({ data: { profile, reviews, trips } });
}
