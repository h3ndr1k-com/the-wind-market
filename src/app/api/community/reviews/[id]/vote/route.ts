import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";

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

async function bumpCount(reviewId: string, delta: number) {
  const svc = createServiceClient();
  const { data: row, error: readErr } = await svc
    .from("spot_reviews")
    .select("helpful_count")
    .eq("id", reviewId)
    .maybeSingle();
  if (readErr || !row) return readErr ?? new Error("review_not_found");
  const next = Math.max(0, (row.helpful_count ?? 0) + delta);
  const { error: writeErr } = await svc
    .from("spot_reviews")
    .update({ helpful_count: next })
    .eq("id", reviewId);
  return writeErr ?? null;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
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
    return NextResponse.json({ error: insertErr.message }, { status: 500 });
  }

  const bumpErr = await bumpCount(id, +1);
  if (bumpErr) {
    return NextResponse.json({ error: "vote_recorded_count_failed" }, { status: 500 });
  }

  return NextResponse.json({ data: { reviewId: id, delta: +1 } });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { data: deleted, error: delErr } = await supabase
    .from("review_votes")
    .delete()
    .eq("review_id", id)
    .eq("user_id", user.id)
    .select("review_id");

  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 500 });
  }

  if ((deleted ?? []).length > 0) {
    const bumpErr = await bumpCount(id, -1);
    if (bumpErr) {
      return NextResponse.json({ error: "unvote_recorded_count_failed" }, { status: 500 });
    }
  }

  return NextResponse.json({ data: { reviewId: id, delta: -1 } });
}
