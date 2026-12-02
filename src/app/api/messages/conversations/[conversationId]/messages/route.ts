import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { z } from "zod";
import { messageFromRow, type MessageRow } from "@/lib/community-mappers";
import { checkMessageRateLimit } from "@/lib/message-rate-limiter";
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

const MESSAGE_SELECT = "id, conversation_id, sender_id, body, read_at, created_at";

const IdParam = z.string().uuid();

const GetQuery = z.object({
  before: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> },
) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { conversationId } = await ctx.params;
  if (!IdParam.safeParse(conversationId).success) {
    return NextResponse.json({ error: "invalid_conversation_id" }, { status: 400 });
  }

  const url = new URL(request.url);
  const parsed = GetQuery.safeParse({
    before: url.searchParams.get("before") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid_query" }, { status: 400 });
  }

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // Keyset pagination, newest first. RLS filters to participants — a
  // non-participant gets an empty list, not an error.
  let query = supabase
    .from("messages")
    .select(MESSAGE_SELECT)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(parsed.data.limit);
  if (parsed.data.before) {
    query = query.lt("created_at", parsed.data.before);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: logServerError("messages/messages", error) }, { status: 500 });
  }
  return NextResponse.json({
    data: ((data ?? []) as MessageRow[]).map(messageFromRow),
  });
}

const PostBody = z.object({
  body: z.string().min(1).max(4000),
});

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> },
) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { conversationId } = await ctx.params;
  if (!IdParam.safeParse(conversationId).success) {
    return NextResponse.json({ error: "invalid_conversation_id" }, { status: 400 });
  }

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

  const limit = await checkMessageRateLimit(user.id);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 60) } },
    );
  }

  const { data, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: user.id,
      body: parsed.data.body,
    })
    .select(MESSAGE_SELECT)
    .single();

  if (error) {
    // RLS denial: not a participant, or the request is pending/declined and
    // the caller isn't allowed to send.
    if (error.code === "42501") {
      return NextResponse.json({ error: "not_allowed" }, { status: 403 });
    }
    return NextResponse.json({ error: logServerError("messages/messages", error) }, { status: 500 });
  }

  return NextResponse.json({ data: messageFromRow(data as MessageRow) }, { status: 201 });
}

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> },
) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const { conversationId } = await ctx.params;
  if (!IdParam.safeParse(conversationId).success) {
    return NextResponse.json({ error: "invalid_conversation_id" }, { status: 400 });
  }

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // Mark everything the other side sent as read. Column-level grant allows
  // read_at only; RLS restricts to messages in the caller's conversations.
  const { data, error } = await supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("conversation_id", conversationId)
    .neq("sender_id", user.id)
    .is("read_at", null)
    .select("id");
  if (error) {
    return NextResponse.json({ error: logServerError("messages/messages", error) }, { status: 500 });
  }

  return NextResponse.json({ data: { updated: (data ?? []).length } });
}
