import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { z } from "zod";
import {
  conversationFromRow,
  pickProfile,
  type ConversationRow,
} from "@/lib/community-mappers";
import {
  authUnconfiguredResponse,
  isSupabaseConfigured,
} from "@/lib/supabase/configured";
import { createServiceClient } from "@/lib/supabase/server";
import type { PublicProfile } from "@/types";
import { logServerError } from "@/lib/api-errors";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function makeClient(
  request: NextRequest,
  pendingCookies: Array<{ name: string; value: string; options: CookieOptions }>,
) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach((c) => pendingCookies.push(c));
        },
      },
    },
  );
}

function jsonWithCookies(
  pendingCookies: Array<{ name: string; value: string; options: CookieOptions }>,
  body: unknown,
  status = 200,
) {
  const response = NextResponse.json(body, { status });
  pendingCookies.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options),
  );
  return response;
}

const CONVERSATION_SELECT =
  "id, user_a, user_b, initiated_by, status, last_message_at, last_message_preview, last_message_sender_id, created_at, updated_at";

const IdParam = z.string().uuid();

export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ conversationId: string }> },
) {
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];
  const { conversationId } = await ctx.params;
  if (!IdParam.safeParse(conversationId).success) {
    return NextResponse.json({ error: "invalid_conversation_id" }, { status: 400 });
  }

  const supabase = makeClient(request, pendingCookies);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return jsonWithCookies(pendingCookies, { error: "not_authenticated" }, 401);
  }

  // RLS returns no row for non-participants — indistinguishable from absent.
  const { data: row, error } = await supabase
    .from("conversations")
    .select(CONVERSATION_SELECT)
    .eq("id", conversationId)
    .maybeSingle();
  if (error) {
    return jsonWithCookies(pendingCookies, { error: logServerError("messages/conversation", error) }, 500);
  }
  if (!row) {
    return jsonWithCookies(pendingCookies, { error: "not_found" }, 404);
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

  return jsonWithCookies(pendingCookies, {
    data: {
      conversation,
      otherParticipant,
      isRequest: conversation.status === "pending" && conversation.initiatedBy !== user.id,
      iAmRequester: conversation.initiatedBy === user.id,
      viewerUserId: user.id,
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
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];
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

  const supabase = makeClient(request, pendingCookies);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return jsonWithCookies(pendingCookies, { error: "not_authenticated" }, 401);
  }

  const nextStatus = parsed.data.action === "accept" ? "accepted" : "declined";
  const logBase = { conversationId, userId: user.id, action: parsed.data.action };

  // Cookie-session UPDATE + maybeSingle() RETURNING is flaky under
  // conversations_recipient_respond: USING requires status='pending', so after
  // a successful flip PostgREST can return zero rows (PGRST116 / empty
  // maybeSingle) even though the row is already accepted. Retry then 403s.
  // Auth from cookies; write/read via service role after an explicit recipient check.
  let admin: ReturnType<typeof createServiceClient> | typeof supabase = supabase;
  try {
    admin = createServiceClient();
  } catch (err) {
    console.warn("PATCH conversation: service role unavailable, using session client", {
      ...logBase,
      error: err instanceof Error ? err.message : "service_unavailable",
    });
  }

  const { data: existing, error: loadError } = await admin
    .from("conversations")
    .select(CONVERSATION_SELECT)
    .eq("id", conversationId)
    .maybeSingle();
  if (loadError) {
    console.error("PATCH conversation load failed:", { ...logBase, error: loadError.message });
    return jsonWithCookies(pendingCookies, { error: logServerError("messages/conversation", loadError), detail: "load_failed" }, 500);
  }
  if (!existing) {
    return jsonWithCookies(pendingCookies, { error: "not_found" }, 404);
  }

  const row = existing as ConversationRow;
  const isParticipant = user.id === row.user_a || user.id === row.user_b;
  const isRecipient = isParticipant && user.id !== row.initiated_by;
  if (!isParticipant) {
    return jsonWithCookies(
      pendingCookies,
      { error: "not_allowed", detail: "not_participant" },
      403,
    );
  }
  if (!isRecipient) {
    return jsonWithCookies(
      pendingCookies,
      { error: "not_allowed", detail: "only_recipient_can_respond" },
      403,
    );
  }

  if (row.status === nextStatus) {
    return jsonWithCookies(pendingCookies, { data: conversationFromRow(row) });
  }
  if (row.status !== "pending") {
    console.warn("PATCH conversation refused:", { ...logBase, status: row.status });
    return jsonWithCookies(
      pendingCookies,
      { error: "not_allowed", detail: `status_is_${row.status}` },
      403,
    );
  }

  const { data: updated, error } = await admin
    .from("conversations")
    .update({ status: nextStatus })
    .eq("id", conversationId)
    .eq("status", "pending")
    .select(CONVERSATION_SELECT)
    .maybeSingle();
  if (error) {
    console.error("PATCH conversation update failed:", {
      ...logBase,
      error: error.message,
      code: error.code,
    });
    return jsonWithCookies(
      pendingCookies,
      { error: logServerError("messages/conversation", error), detail: error.code ?? "update_failed" },
      500,
    );
  }

  if (!updated) {
    const { data: reread } = await admin
      .from("conversations")
      .select(CONVERSATION_SELECT)
      .eq("id", conversationId)
      .maybeSingle();
    if (reread && (reread as ConversationRow).status === nextStatus) {
      console.warn("PATCH conversation empty RETURNING; reread succeeded", logBase);
      return jsonWithCookies(pendingCookies, { data: conversationFromRow(reread as ConversationRow) });
    }
    if (reread && (reread as ConversationRow).status !== "pending") {
      return jsonWithCookies(pendingCookies, { error: "conversation_changed" }, 409);
    }
    console.error("PATCH conversation empty update", logBase);
    return jsonWithCookies(
      pendingCookies,
      { error: "update_failed", detail: "empty_returning" },
      500,
    );
  }

  return jsonWithCookies(pendingCookies, { data: conversationFromRow(updated as ConversationRow) });
}
