import { beforeEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.fn();
const from = vi.fn();

vi.mock("@/lib/email", async () => {
  const actual = await vi.importActual<typeof import("@/lib/email")>("@/lib/email");
  return { ...actual, sendEmail: (...args: unknown[]) => sendEmail(...args) };
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from }),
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
    sendEmail.mockResolvedValue({ ok: true, id: "re_1" });

    const result = await notifyMessageRequest({
      conversationId: "467a9b71-74ff-4f96-b7e0-7d44d8444d65",
      recipientUserId: "recipient",
      requesterUserId: "requester",
    });

    expect(result).toEqual({ ok: true, id: "re_1" });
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
    expect(payload.html).toContain("https://www.thewindmarket.com/community");
    expect(payload.text).toContain("https://www.thewindmarket.com/community");
  });

  it("skips send when the recipient has no email", async () => {
    from.mockImplementation(() =>
      profileQuery({ data: { email: null, display_name: "X" } }),
    );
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
