import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const insertSingle = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: { getUser },
    from: () => ({
      insert: () => ({
        select: () => ({ single: insertSingle }),
      }),
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    }),
  })),
}));

vi.mock("@/lib/message-rate-limiter", () => ({
  checkMessageRateLimit: () => ({ allowed: true }),
}));

import { NextRequest } from "next/server";
import { POST } from "./route";

const senderId = "11111111-1111-4111-8111-111111111111";
const convoId = "33333333-3333-4333-8333-333333333333";

function postReq(body: unknown) {
  return new NextRequest(`http://localhost/api/messages/conversations/${convoId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/messages/conversations/[id]/messages", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    getUser.mockReset();
    insertSingle.mockReset();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    getUser.mockResolvedValue({ data: { user: { id: senderId } }, error: null });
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
    const res = await POST(postReq({ body: "hello" }), {
      params: Promise.resolve({ conversationId: convoId }),
    });
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ error: "auth_unconfigured" });
    expect(getUser).not.toHaveBeenCalled();
  });

  it("returns 201 when insert succeeds (accepted thread or pending initiator)", async () => {
    insertSingle.mockResolvedValue({
      data: {
        id: "44444444-4444-4444-8444-444444444444",
        conversation_id: convoId,
        sender_id: senderId,
        body: "hello",
        read_at: null,
        created_at: "2026-10-07T00:00:00.000Z",
      },
      error: null,
    });

    const res = await POST(postReq({ body: "hello" }), {
      params: Promise.resolve({ conversationId: convoId }),
    });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.body).toBe("hello");
    expect(json.data.senderId).toBe(senderId);
  });

  it("maps RLS denial (pending recipient / non-participant) to not_allowed", async () => {
    insertSingle.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "new row violates row-level security" },
    });

    const res = await POST(postReq({ body: "blocked" }), {
      params: Promise.resolve({ conversationId: convoId }),
    });
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error).toBe("not_allowed");
  });
});
