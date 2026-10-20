import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const maybeSingle = vi.fn();
const updateMaybeSingle = vi.fn();
const updateFilters = new Map<string, unknown>();
function updateQuery() {
  return {
    eq(key: string, value: unknown) { updateFilters.set(key, value); return this; },
    select: () => ({ maybeSingle: updateMaybeSingle }),
  };
}

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: { getUser },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle }),
      }),
      update: updateQuery,
    }),
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle }),
      }),
      update: updateQuery,
    }),
  }),
}));

import { NextRequest } from "next/server";
import { PATCH } from "./route";

const recipientId = "22222222-2222-4222-8222-222222222222";
const requesterId = "11111111-1111-4111-8111-111111111111";
const convoId = "33333333-3333-4333-8333-333333333333";

const pendingRow = {
  id: convoId,
  user_a: requesterId,
  user_b: recipientId,
  initiated_by: requesterId,
  status: "pending",
  last_message_at: null,
  last_message_preview: null,
  last_message_sender_id: null,
  created_at: "2026-09-24T00:00:00.000Z",
  updated_at: "2026-09-24T00:00:00.000Z",
};

function patchReq(action: string) {
  return new NextRequest(`http://localhost/api/messages/conversations/${convoId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action }),
  });
}

describe("PATCH /api/messages/conversations/[conversationId]", () => {
  beforeEach(() => {
    updateFilters.clear();
    getUser.mockReset();
    maybeSingle.mockReset();
    updateMaybeSingle.mockReset();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    getUser.mockResolvedValue({ data: { user: { id: recipientId } }, error: null });
  });

  it("does not overwrite a competing response after reading pending", async () => {
    maybeSingle.mockResolvedValueOnce({ data: pendingRow, error: null })
      .mockResolvedValueOnce({ data: { ...pendingRow, status: "declined" }, error: null });
    // A second request declined between this request's read and update.
    updateMaybeSingle.mockImplementation(async () => ({
      data: updateFilters.get("status") === "pending" ? null : { ...pendingRow, status: "accepted" },
      error: null,
    }));
    const res = await PATCH(patchReq("accept"), { params: Promise.resolve({ conversationId: convoId }) });
    expect(res.status).toBe(409);
  });

  it("accepts a pending request for the recipient", async () => {
    maybeSingle.mockResolvedValue({ data: pendingRow, error: null });
    updateMaybeSingle.mockResolvedValue({
      data: { ...pendingRow, status: "accepted" },
      error: null,
    });

    const res = await PATCH(patchReq("accept"), { params: Promise.resolve({ conversationId: convoId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe("accepted");
  });

  it("is idempotent when the request is already accepted", async () => {
    maybeSingle.mockResolvedValue({
      data: { ...pendingRow, status: "accepted" },
      error: null,
    });

    const res = await PATCH(patchReq("accept"), { params: Promise.resolve({ conversationId: convoId }) });
    expect(res.status).toBe(200);
    expect(updateMaybeSingle).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.data.status).toBe("accepted");
  });

  it("recovers when UPDATE RETURNING is empty but the row flipped", async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: pendingRow, error: null })
      .mockResolvedValueOnce({ data: { ...pendingRow, status: "accepted" }, error: null });
    updateMaybeSingle.mockResolvedValue({ data: null, error: null });

    const res = await PATCH(patchReq("accept"), { params: Promise.resolve({ conversationId: convoId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe("accepted");
  });

  it("returns not_allowed with detail when the requester tries to accept", async () => {
    getUser.mockResolvedValue({ data: { user: { id: requesterId } }, error: null });
    maybeSingle.mockResolvedValue({ data: pendingRow, error: null });

    const res = await PATCH(patchReq("accept"), { params: Promise.resolve({ conversationId: convoId }) });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("not_allowed");
    expect(body.detail).toBe("only_recipient_can_respond");
  });
});
