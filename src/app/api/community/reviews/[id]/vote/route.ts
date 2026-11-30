import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  authUnconfiguredResponse,
  isSupabaseConfigured,
} from "@/lib/supabase/configured";
import { logServerError } from "@/lib/api-errors";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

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

// helpful_count is maintained by the review_votes_sync_count DB trigger
// (migration 013) — one atomic statement per vote change, no lost increments
// under concurrency and no half-committed vote-without-count state. These
// handlers only write the vote row and read the resulting count back.
async function readCount(supabase: ReturnType<typeof makeClient>, reviewId: string) {
  const { data } = await supabase
    .from("spot_reviews")
    .select("helpful_count")
    .eq("id", reviewId)
    .maybeSingle();
  return data?.helpful_count ?? null;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { error: insertErr } = await supabase
    .from("review_votes")
    .insert({ review_id: id, user_id: user.id });

  if (insertErr) {
    // Unique-violation = the user already voted.
    if (insertErr.code === "23505") {
      return NextResponse.json({ error: "already_voted" }, { status: 409 });
    }
    // FK violation = the review doesn't exist.
    if (insertErr.code === "23503") {
      return NextResponse.json({ error: "review_not_found" }, { status: 404 });
    }
    return NextResponse.json({ error: logServerError("community/review-vote", insertErr) }, { status: 500 });
  }

  return NextResponse.json({
    data: { reviewId: id, delta: +1, helpfulCount: await readCount(supabase, id) },
  });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { error: delErr } = await supabase
    .from("review_votes")
    .delete()
    .eq("review_id", id)
    .eq("user_id", user.id);

  if (delErr) {
    return NextResponse.json({ error: logServerError("community/review-vote", delErr) }, { status: 500 });
  }

  return NextResponse.json({
    data: { reviewId: id, delta: -1, helpfulCount: await readCount(supabase, id) },
  });
}
