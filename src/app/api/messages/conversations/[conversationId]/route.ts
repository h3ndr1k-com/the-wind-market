import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { z } from "zod";
import {
  conversationFromRow,
  pickProfile,
  type ConversationRow,
} from "@/lib/community-mappers";
import type { PublicProfile } from "@/types";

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

const IdParam = z.string().uuid();

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> },
) {
  const { conversationId } = await ctx.params;
  if (!IdParam.safeParse(conversationId).success) {
    return NextResponse.json({ error: "invalid_conversation_id" }, { status: 400 });
  }

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // RLS returns no row for non-participants — indistinguishable from absent.
  const { data: row, error } = await supabase
    .from("conversations")
    .select(CONVERSATION_SELECT)
    .eq("id", conversationId)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const conversation = conversationFromRow(row as ConversationRow);
  const otherId = conversation.userA === user.id ? conversation.userB : conversation.userA;
  const { data: profileRow } = await supabase
    .from("public_profiles")
    .select("user_id, display_name, avatar_url, skill_level, home_base, bio")
    .eq("user_id", otherId)
    .maybeSingle();

  const otherParticipant: PublicProfile =
    pickProfile(profileRow) ??
    ({
      userId: otherId,
      displayName: null,
      avatarUrl: null,
      skillLevel: null,
      homeBase: null,
      bio: null,
    } satisfies PublicProfile);

  return NextResponse.json({
    data: {
      conversation,
      otherParticipant,
      isRequest: conversation.status === "pending" && conversation.initiatedBy !== user.id,
      iAmRequester: conversation.initiatedBy === user.id,
    },
  });
}

const PatchBody = z.object({
  action: z.enum(["accept", "decline"]),
});

export async function PATCH(
  request: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> },
) {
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
  const parsed = PatchBody.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "invalid_body" }, { status: 400 });
  }

  const supabase = makeClient(request);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const status = parsed.data.action === "accept" ? "accepted" : "declined";

  // RLS conversations_recipient_respond restricts this to the recipient of a
  // pending request; anyone else updates zero rows.
  const { data: updated, error } = await supabase
    .from("conversations")
    .update({ status })
    .eq("id", conversationId)
    .select(CONVERSATION_SELECT)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!updated) {
    return NextResponse.json({ error: "not_allowed" }, { status: 403 });
  }

  return NextResponse.json({ data: conversationFromRow(updated as ConversationRow) });
}
