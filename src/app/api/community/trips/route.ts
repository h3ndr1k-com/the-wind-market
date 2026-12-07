import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { z } from "zod";
import { resolveSpotId, spotIdsFor } from "@/lib/spot-aliases";
import { tripFromRow } from "@/lib/community-mappers";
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

const PUBLIC_WINDOW_DAYS = 90;
const RECENT_LIMIT = 20;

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

const TRIP_SELECT =
  "id, user_id, spot_id, destination_id, date_start, date_end, visibility, note, created_at";

interface RawTrip {
  id: string;
  user_id: string;
  spot_id: string;
  destination_id: string | null;
  date_start: string;
  date_end: string;
  visibility: string;
  note: string | null;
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

async function attachProfiles(
  supabase: SupabaseClient,
  rows: RawTrip[],
): Promise<ReturnType<typeof tripFromRow>[]> {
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
  return rows.map((r) => tripFromRow({ ...r, public_profiles: byUser.get(r.user_id) ?? null }));
}

const GetQuery = z
  .object({
    spotId: z.string().min(1).optional(),
    userId: z.literal("me").optional(),
    recent: z.literal("1").optional(),
  })
  .refine(
    (q) => !!(q.spotId || q.userId || q.recent),
    "missing query: spotId, userId, or recent required",
  );

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const url = new URL(request.url);
  const parsed = GetQuery.safeParse({
    spotId: url.searchParams.get("spotId") ?? undefined,
    userId: url.searchParams.get("userId") ?? undefined,
    recent: url.searchParams.get("recent") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid_query" }, { status: 400 });
  }
  const { spotId, userId } = parsed.data;

  const supabase = makeClient(request);

  if (userId === "me") {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
    }
    const { data, error } = await supabase
      .from("user_trips")
      .select(TRIP_SELECT)
      .eq("user_id", user.id)
      .order("date_start", { ascending: false });
    if (error) {
      return NextResponse.json({ error: logServerError("community/trips", error) }, { status: 500 });
    }
    return NextResponse.json({ data: await attachProfiles(supabase, (data ?? []) as RawTrip[]) });
  }

  if (spotId) {
    const today = new Date().toISOString().slice(0, 10);
    const horizon = new Date();
    horizon.setUTCDate(horizon.getUTCDate() + PUBLIC_WINDOW_DAYS);
    const horizonStr = horizon.toISOString().slice(0, 10);

    const { data, error } = await supabase
      .from("user_trips")
      .select(TRIP_SELECT)
      .in("spot_id", spotIdsFor(spotId))
      .eq("visibility", "public")
      .gte("date_end", today)
      .lte("date_start", horizonStr)
      .order("date_start", { ascending: true })
      .limit(50);
    if (error) {
      return NextResponse.json({ error: logServerError("community/trips", error) }, { status: 500 });
    }
    return NextResponse.json({ data: await attachProfiles(supabase, (data ?? []) as RawTrip[]) });
  }

  // recent === "1": public and identical for every visitor → anon + CDN cache.
  const pub = anonSupabaseClient();
  const { data, error } = await pub
    .from("user_trips")
    .select(TRIP_SELECT)
    .eq("visibility", "public")
    .order("created_at", { ascending: false })
    .limit(RECENT_LIMIT);
  if (error) {
    return NextResponse.json({ error: logServerError("community/trips", error) }, { status: 500 });
  }
  return NextResponse.json(
    { data: await attachProfiles(pub, (data ?? []) as RawTrip[]) },
    { headers: { "Cache-Control": PUBLIC_FEED_CACHE_CONTROL } },
  );
}

const PostBody = z
  .object({
    spot_id: z.string().min(1).max(100),
    destination_id: z.string().min(1).max(100).nullable().optional(),
    date_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    date_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    visibility: z.enum(["public", "followers", "private"]).default("public"),
    note: z.string().max(280).nullable().optional(),
  })
  .refine((b) => b.date_end >= b.date_start, "date_end must be >= date_start");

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

  const row = {
    user_id: user.id,
    spot_id: resolveSpotId(parsed.data.spot_id),
    destination_id: parsed.data.destination_id ?? null,
    date_start: parsed.data.date_start,
    date_end: parsed.data.date_end,
    visibility: parsed.data.visibility,
    note: parsed.data.note ?? null,
  };

  const { data, error } = await supabase
    .from("user_trips")
    .insert(row)
    .select(TRIP_SELECT)
    .single();

  if (error) {
    return NextResponse.json({ error: logServerError("community/trips", error) }, { status: 500 });
  }
  const [trip] = await attachProfiles(supabase, [data as RawTrip]);
  return NextResponse.json({ data: trip }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "missing_id" }, { status: 400 });
  }

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { error } = await supabase
    .from("user_trips")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: logServerError("community/trips", error) }, { status: 500 });
  }
  return NextResponse.json({ data: { id } });
}
