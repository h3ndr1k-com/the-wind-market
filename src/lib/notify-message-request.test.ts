import { beforeEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.fn();
const from = vi.fn();
const getUserById = vi.fn();

vi.mock("@/lib/email", async () => {
  const actual = await vi.importActual<typeof import("@/lib/email")>("@/lib/email");
  return { ...actual, sendEmail: (...args: unknown[]) => sendEmail(...args) };
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from,
    auth: { admin: { getUserById } },
  }),
}));

import { notifyMessageRequest } from "./notify-message-request";

function profileQuery(result: { data: unknown }) {
  return {
    select: () => ({
      eq: () => ({
        maybeSingle: async () => result,
      }),
    }),
  };
}

describe("notifyMessageRequest", () => {
  beforeEach(() => {
    sendEmail.mockReset();
    from.mockReset();
    getUserById.mockReset();
    getUserById.mockResolvedValue({
      data: { user: { email: "js@example.com" } },
      error: null,
    });
    process.env.NEXT_PUBLIC_SITE_URL = "https://www.thewindmarket.com";
  });

  it("sends an accept-link email to the recipient profile email", async () => {
    from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: (cols: string) => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => {
                if (cols.includes("email")) {
                  return {
                    data: { email: "js@example.com", display_name: "JS Gagnon" },
                  };
                }
                if (id === "requester") {
                  return { data: { display_name: "Hendrik Kaiser" } };
                }
                return { data: null };
              },
            }),
          }),
        };
      }
      return profileQuery({ data: null });
    });
    getUserById.mockResolvedValue({
      data: { user: { email: "js@example.com" } },
      error: null,
    });
    sendEmail.mockResolvedValue({ ok: true, id: "re_1" });

    const result = await notifyMessageRequest({
      conversationId: "467a9b71-74ff-4f96-b7e0-7d44d8444d65",
      recipientUserId: "recipient",
      requesterUserId: "requester",
    });

    expect(result).toEqual({ ok: true, id: "re_1" });
    expect(getUserById).toHaveBeenCalledWith("recipient");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const payload = sendEmail.mock.calls[0][0] as {
      to: string;
      subject: string;
      html: string;
      text: string;
    };
    expect(payload.to).toBe("js@example.com");
    expect(payload.subject).toContain("Hendrik");
    expect(payload.html).toContain("Hey JS,");
    expect(payload.html).toContain("Accept chat");
    const acceptHref =
      "https://www.thewindmarket.com/login?from=%2Fmessages";
    expect(payload.html).toContain(acceptHref);
    expect(payload.text).toContain(acceptHref);
  });

  it("falls back to A Fellow Kiter when the requester has no display name", async () => {
    from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: (cols: string) => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => {
                if (cols.includes("email")) {
                  return {
                    data: { email: "js@example.com", display_name: "JS Gagnon" },
                  };
                }
                if (id === "requester") {
                  return { data: { display_name: "  " } };
                }
                return { data: null };
              },
            }),
          }),
        };
      }
      return profileQuery({ data: null });
    });
    sendEmail.mockResolvedValue({ ok: true, id: "re_3" });

    await notifyMessageRequest({
      conversationId: "c1",
      recipientUserId: "recipient",
      requesterUserId: "requester",
    });

    const payload = sendEmail.mock.calls[0][0] as { subject: string; html: string };
    expect(payload.subject).toBe("A Fellow Kiter wants to chat on The Wind Market");
    expect(payload.html).toContain("A Fellow Kiter wants to chat");
    expect(payload.html).not.toContain("A rider");
  });

  it("falls back to auth.users email when profile email is missing", async () => {
    from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: (cols: string) => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => {
                if (cols.includes("email")) {
                  return { data: { email: "", display_name: "Pat" } };
                }
                if (id === "requester") {
                  return { data: { display_name: "Alex" } };
                }
                return { data: null };
              },
            }),
          }),
        };
      }
      return profileQuery({ data: null });
    });
    getUserById.mockResolvedValue({
      data: { user: { email: "pat@example.com" } },
      error: null,
    });
    sendEmail.mockResolvedValue({ ok: true, id: "re_2" });

    const result = await notifyMessageRequest({
      conversationId: "c1",
      recipientUserId: "recipient",
      requesterUserId: "requester",
    });

    expect(result.ok).toBe(true);
    expect(getUserById).toHaveBeenCalledWith("recipient");
    expect(sendEmail.mock.calls[0][0].to).toBe("pat@example.com");
  });

  it("prefers auth.users email over a stale profile email", async () => {
    from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: (cols: string) => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => {
                if (cols.includes("email")) {
                  return { data: { email: "old@example.com", display_name: "Pat" } };
                }
                if (id === "requester") {
                  return { data: { display_name: "Alex" } };
                }
                return { data: null };
              },
            }),
          }),
        };
      }
      return profileQuery({ data: null });
    });
    getUserById.mockResolvedValue({
      data: { user: { email: "pat@example.com" } },
      error: null,
    });
    sendEmail.mockResolvedValue({ ok: true, id: "re_3" });

    const result = await notifyMessageRequest({
      conversationId: "c1",
      recipientUserId: "recipient",
      requesterUserId: "requester",
    });

    expect(result.ok).toBe(true);
    expect(sendEmail.mock.calls[0][0].to).toBe("pat@example.com");
  });

  it("falls back to profile email when auth email is invalid", async () => {
    from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: (cols: string) => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => {
                if (cols.includes("email")) {
                  return { data: { email: "  pat@example.com  ", display_name: "Pat" } };
                }
                if (id === "requester") {
                  return { data: { display_name: "Alex" } };
                }
                return { data: null };
              },
            }),
          }),
        };
      }
      return profileQuery({ data: null });
    });
    getUserById.mockResolvedValue({
      data: { user: { email: "not-an-email" } },
      error: null,
    });
    sendEmail.mockResolvedValue({ ok: true, id: "re_4" });

    await notifyMessageRequest({
      conversationId: "c1",
      recipientUserId: "recipient",
      requesterUserId: "requester",
    });
    expect(sendEmail.mock.calls[0][0].to).toBe("pat@example.com");
  });

  it("skips send when the recipient has no email", async () => {
    from.mockImplementation((table: string) => {
      if (table === "profiles") {
        return profileQuery({ data: { email: null, display_name: "X" } });
      }
      return profileQuery({ data: null });
    });
    getUserById.mockResolvedValue({ data: { user: { email: null } }, error: null });

    const result = await notifyMessageRequest({
      conversationId: "c1",
      recipientUserId: "recipient",
      requesterUserId: "requester",
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("recipient_email_missing");
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
