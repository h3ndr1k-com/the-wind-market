import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const maybeSingle = vi.fn();
const insertSingle = vi.fn();
const notifyMessageRequest = vi.fn();
const checkMessageRequestNotifyRateLimit = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: { getUser },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle }),
        }),
        or: () => ({
          neq: () => ({
            order: async () => ({ data: [], error: null }),
          }),
        }),
      }),
      insert: () => ({
        select: () => ({ single: insertSingle }),
      }),
    }),
  })),
}));

vi.mock("@/lib/notify-message-request", () => ({
  notifyMessageRequest: (...args: unknown[]) => notifyMessageRequest(...args),
}));

vi.mock("@/lib/message-rate-limiter", () => ({
  checkConvoCreateRateLimit: async () => ({ allowed: true }),
  checkMessageRequestNotifyRateLimit: (...args: unknown[]) =>
    checkMessageRequestNotifyRateLimit(...args),
}));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/messages/conversations/route";

const requesterId = "11111111-1111-4111-8111-111111111111";
const targetId = "22222222-2222-4222-8222-222222222222";
const convoId = "33333333-3333-4333-8333-333333333333";

function postReq(body: unknown) {
  return new NextRequest("http://localhost/api/messages/conversations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/messages/conversations", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    getUser.mockReset();
    maybeSingle.mockReset();
    insertSingle.mockReset();
    notifyMessageRequest.mockReset();
    notifyMessageRequest.mockResolvedValue({ ok: true });
    checkMessageRequestNotifyRateLimit.mockReset();
    checkMessageRequestNotifyRateLimit.mockReturnValue({ allowed: true });
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
  });

  it("returns 503 auth_unconfigured when Supabase env is missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const res = await POST(postReq({ targetUserId: targetId }));
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ error: "auth_unconfigured" });
    expect(getUser).not.toHaveBeenCalled();
  });

  it("emails the recipient only when a new pending request is created", async () => {
    getUser.mockResolvedValue({ data: { user: { id: requesterId } }, error: null });
    maybeSingle.mockResolvedValue({ data: null, error: null });
    insertSingle.mockResolvedValue({
      data: {
        id: convoId,
        user_a: requesterId,
        user_b: targetId,
        initiated_by: requesterId,
        status: "pending",
        last_message_at: null,
        last_message_preview: null,
        last_message_sender_id: null,
        created_at: "2026-09-24T00:00:00.000Z",
        updated_at: "2026-09-24T00:00:00.000Z",
      },
      error: null,
    });

    const res = await POST(postReq({ targetUserId: targetId }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.emailSent).toBe(true);
    expect(notifyMessageRequest).toHaveBeenCalledWith({
      conversationId: convoId,
      recipientUserId: targetId,
      requesterUserId: requesterId,
    });
  });

  it("re-emails when a pending request is posted again", async () => {
    getUser.mockResolvedValue({ data: { user: { id: requesterId } }, error: null });
    maybeSingle.mockResolvedValue({
      data: {
        id: convoId,
        user_a: requesterId,
        user_b: targetId,
        initiated_by: requesterId,
        status: "pending",
        last_message_at: null,
        last_message_preview: null,
        last_message_sender_id: null,
        created_at: "2026-09-24T00:00:00.000Z",
        updated_at: "2026-09-24T00:00:00.000Z",
      },
      error: null,
    });

    const res = await POST(postReq({ targetUserId: targetId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.emailSent).toBe(true);
    expect(notifyMessageRequest).toHaveBeenCalledWith({
      conversationId: convoId,
      recipientUserId: targetId,
      requesterUserId: requesterId,
    });
  });

  it("does not re-email accepted conversations", async () => {
    getUser.mockResolvedValue({ data: { user: { id: requesterId } }, error: null });
    maybeSingle.mockResolvedValue({
      data: {
        id: convoId,
        user_a: requesterId,
        user_b: targetId,
        initiated_by: requesterId,
        status: "accepted",
        last_message_at: null,
        last_message_preview: null,
        last_message_sender_id: null,
        created_at: "2026-09-24T00:00:00.000Z",
        updated_at: "2026-09-24T00:00:00.000Z",
      },
      error: null,
    });

    const res = await POST(postReq({ targetUserId: targetId }));
    expect(res.status).toBe(200);
    expect(notifyMessageRequest).not.toHaveBeenCalled();
  });

  it("returns notify_rate_limited without sending when pending retry is too soon", async () => {
    getUser.mockResolvedValue({ data: { user: { id: requesterId } }, error: null });
    checkMessageRequestNotifyRateLimit.mockReturnValue({ allowed: false, retryAfter: 40 });
    maybeSingle.mockResolvedValue({
      data: {
        id: convoId,
        user_a: requesterId,
        user_b: targetId,
        initiated_by: requesterId,
        status: "pending",
        last_message_at: null,
        last_message_preview: null,
        last_message_sender_id: null,
        created_at: "2026-09-24T00:00:00.000Z",
        updated_at: "2026-09-24T00:00:00.000Z",
      },
      error: null,
    });

    const res = await POST(postReq({ targetUserId: targetId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.emailSent).toBe(false);
    expect(body.emailError).toBe("notify_rate_limited");
    expect(notifyMessageRequest).not.toHaveBeenCalled();
  });

  it("includes emailSent false when notify fails", async () => {
    getUser.mockResolvedValue({ data: { user: { id: requesterId } }, error: null });
    maybeSingle.mockResolvedValue({ data: null, error: null });
    insertSingle.mockResolvedValue({
      data: {
        id: convoId,
        user_a: requesterId,
        user_b: targetId,
        initiated_by: requesterId,
        status: "pending",
        last_message_at: null,
        last_message_preview: null,
        last_message_sender_id: null,
        created_at: "2026-09-24T00:00:00.000Z",
        updated_at: "2026-09-24T00:00:00.000Z",
      },
      error: null,
    });
    notifyMessageRequest.mockResolvedValue({ ok: false, error: "RESEND_API_KEY missing" });

    const res = await POST(postReq({ targetUserId: targetId }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.emailSent).toBe(false);
    expect(body.emailError).toBe("RESEND_API_KEY missing");
  });
});
