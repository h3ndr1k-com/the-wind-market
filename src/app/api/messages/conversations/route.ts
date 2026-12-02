import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { z } from "zod";
import {
  conversationFromRow,
  pickProfile,
  type ConversationRow,
} from "@/lib/community-mappers";
import {
  checkConvoCreateRateLimit,
  checkMessageRequestNotifyRateLimit,
} from "@/lib/message-rate-limiter";
import { notifyMessageRequest } from "@/lib/notify-message-request";
import {
  authUnconfiguredResponse,
  isSupabaseConfigured,
} from "@/lib/supabase/configured";
import type { ConversationSummary, PublicProfile } from "@/types";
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

const CONVERSATION_SELECT =
  "id, user_a, user_b, initiated_by, status, last_message_at, last_message_preview, last_message_sender_id, created_at, updated_at";

export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { data: rows, error } = await supabase
    .from("conversations")
    .select(CONVERSATION_SELECT)
    .or(`user_a.eq.${user.id},user_b.eq.${user.id}`)
    .neq("status", "declined")
    .order("last_message_at", { ascending: false, nullsFirst: false });
  if (error) {
    return NextResponse.json({ error: logServerError("messages/conversations", error) }, { status: 500 });
  }

  const conversations = ((rows ?? []) as ConversationRow[]).map(conversationFromRow);
  if (!conversations.length) {
    return NextResponse.json({ data: [] });
  }

  const otherIds = conversations.map((c) => (c.userA === user.id ? c.userB : c.userA));
  const convoIds = conversations.map((c) => c.id);

  const [profilesRes, unreadRes] = await Promise.all([
    supabase
      .from("public_profiles")
      .select("user_id, display_name, avatar_url, skill_level, home_base, bio")
      .in("user_id", otherIds),
    // RLS scopes rows to the caller's conversations; count unread per convo
    // client-side from the id list (2 queries total, no N+1).
    supabase
      .from("messages")
      .select("conversation_id")
      .in("conversation_id", convoIds)
      .neq("sender_id", user.id)
      .is("read_at", null),
  ]);

  const profileByUser = new Map<string, PublicProfile>();
  for (const p of profilesRes.data ?? []) {
    const mapped = pickProfile(p);
    if (mapped) profileByUser.set(mapped.userId, mapped);
  }
  const unreadByConvo = new Map<string, number>();
  for (const m of (unreadRes.data ?? []) as { conversation_id: string }[]) {
    unreadByConvo.set(m.conversation_id, (unreadByConvo.get(m.conversation_id) ?? 0) + 1);
  }

  const summaries: ConversationSummary[] = conversations.map((conversation) => {
    const otherId = conversation.userA === user.id ? conversation.userB : conversation.userA;
    const isRequest = conversation.status === "pending" && conversation.initiatedBy !== user.id;
    const unread = unreadByConvo.get(conversation.id) ?? 0;
    return {
      conversation,
      otherParticipant:
        profileByUser.get(otherId) ??
        ({
          userId: otherId,
          displayName: null,
          avatarUrl: null,
          skillLevel: null,
          homeBase: null,
          bio: null,
        } satisfies PublicProfile),
      unreadCount: isRequest ? Math.max(unread, 1) : unread,
      isRequest,
      iAmRequester: conversation.initiatedBy === user.id,
    };
  });

  return NextResponse.json({ data: summaries });
}

const PostBody = z.object({
  targetUserId: z.string().uuid(),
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

  const { targetUserId } = parsed.data;
  if (targetUserId === user.id) {
    return NextResponse.json({ error: "cannot_message_self" }, { status: 400 });
  }

  const limit = await checkConvoCreateRateLimit(user.id);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 60) } },
    );
  }

  // Canonical order (user_a < user_b) makes the pair unique-constraint-safe.
  const [userA, userB] = [user.id, targetUserId].sort();

  const { data: existing, error: findError } = await supabase
    .from("conversations")
    .select(CONVERSATION_SELECT)
    .eq("user_a", userA)
    .eq("user_b", userB)
    .maybeSingle();
  if (findError) {
    return NextResponse.json({ error: logServerError("messages/conversations", findError) }, { status: 500 });
  }
  if (existing) {
    return respondForExisting(
      conversationFromRow(existing as ConversationRow),
      user.id,
      targetUserId,
    );
  }

  const { data: created, error: insertError } = await supabase
    .from("conversations")
    .insert({ user_a: userA, user_b: userB, initiated_by: user.id })
    .select(CONVERSATION_SELECT)
    .single();

  if (insertError) {
    // 23505: lost the find-or-create race — the row exists now, return it.
    if (insertError.code === "23505") {
      const { data: raced } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .eq("user_a", userA)
        .eq("user_b", userB)
        .maybeSingle();
      if (raced) {
        return respondForExisting(
          conversationFromRow(raced as ConversationRow),
          user.id,
          targetUserId,
        );
      }
    }
    return NextResponse.json({ error: logServerError("messages/conversations", insertError) }, { status: 500 });
  }

  const conversation = conversationFromRow(created as ConversationRow);
  checkMessageRequestNotifyRateLimit(conversation.id);
  return jsonWithEmail(conversation, await notifyBestEffort(conversation.id, targetUserId, user.id), 201);
}

function jsonWithEmail(
  conversation: ReturnType<typeof conversationFromRow>,
  emailResult: { ok: boolean; error?: string },
  status: number,
) {
  return NextResponse.json(
    {
      data: conversation,
      emailSent: emailResult.ok,
      ...(emailResult.ok ? {} : { emailError: emailResult.error ?? "send_failed" }),
    },
    { status },
  );
}

async function notifyBestEffort(
  conversationId: string,
  recipientUserId: string,
  requesterUserId: string,
) {
  return notifyMessageRequest({
    conversationId,
    recipientUserId,
    requesterUserId,
  }).catch((err) => {
    console.error("notifyMessageRequest:", err);
    return { ok: false as const, error: "notify_failed" };
  });
}

async function respondForExisting(
  conversation: ReturnType<typeof conversationFromRow>,
  requesterUserId: string,
  targetUserId: string,
) {
  const isPendingRetry =
    conversation.status === "pending" && conversation.initiatedBy === requesterUserId;
  if (!isPendingRetry) {
    return NextResponse.json({ data: conversation });
  }

  const notifyLimit = checkMessageRequestNotifyRateLimit(conversation.id);
  if (!notifyLimit.allowed) {
    return NextResponse.json({
      data: conversation,
      emailSent: false,
      emailError: "notify_rate_limited",
    });
  }

  return jsonWithEmail(
    conversation,
    await notifyBestEffort(conversation.id, targetUserId, requesterUserId),
    200,
  );
}
