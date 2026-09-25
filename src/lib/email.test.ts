import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RESEND_FROM_TEST_DOMAIN_ERROR,
  VERIFIED_DEFAULT_FROM,
  isResendTestFrom,
  renderMessageRequestEmail,
  resolveEmailFrom,
  sendEmail,
} from "./email";

describe("renderMessageRequestEmail", () => {
  it("greets the recipient and uses a single Accept chat button", () => {
    const rendered = renderMessageRequestEmail({
      requesterName: "Hélène Bouchard",
      recipientName: "Hendrik Kaiser",
      acceptUrl: "https://www.thewindmarket.com/login?from=%2Fmessages",
      logoUrl: "https://www.thewindmarket.com/logo-email.png",
    });
    expect(rendered.subject).toBe("Hélène wants to chat on The Wind Market");
    expect(rendered.html).toContain("Hey Hendrik,");
    expect(rendered.html).toContain("Hélène wants to chat");
    expect(rendered.html).toContain("Hélène sent you a message request");
    expect(rendered.html).toContain("Accept chat");
    expect(rendered.html.match(/Accept chat/g)?.length).toBe(1);
    expect(rendered.html).not.toContain("Open community");
    expect(rendered.html).toContain('bgcolor="#ffffff"');
    expect(rendered.html).toContain('bgcolor="#2997ff"');
    expect(rendered.html).toContain('src="https://www.thewindmarket.com/logo-email.png"');
    expect(rendered.html).toContain('href="https://www.thewindmarket.com/login?from=%2Fmessages"');
    expect(rendered.text).toContain("Hey Hendrik");
  });

  it("uses A Fellow Kiter when the requester has no usable name", () => {
    for (const requesterName of ["", "   ", "A", "A rider"]) {
      const rendered = renderMessageRequestEmail({
        requesterName,
        recipientName: "Hendrik",
        acceptUrl: "https://www.thewindmarket.com/login?from=%2Fmessages",
      });
      expect(rendered.subject).toBe("A Fellow Kiter wants to chat on The Wind Market");
      expect(rendered.html).toContain("A Fellow Kiter wants to chat");
      expect(rendered.html).not.toContain(">A wants to chat");
      expect(rendered.text).toContain("A Fellow Kiter wants to chat");
    }
  });

  it("escapes requester names in HTML", () => {
    const rendered = renderMessageRequestEmail({
      requesterName: '<script>alert(1)</script>',
      recipientName: "Hendrik",
      acceptUrl: "https://www.thewindmarket.com/login?from=%2Fmessages",
    });
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
  });
});

describe("sendEmail from-address", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("treats resend.dev as the test sender", () => {
    expect(isResendTestFrom("Kite App <onboarding@resend.dev>")).toBe(true);
    expect(isResendTestFrom("The Wind Market <noreply@thewindmarket.com>")).toBe(false);
  });

  it("defaults to the verified thewindmarket.com sender", () => {
    vi.stubEnv("RESEND_FROM", "");
    expect(resolveEmailFrom()).toBe(VERIFIED_DEFAULT_FROM);
  });

  it("refuses resend.dev in production without calling Resend", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_FROM", "Kite App <onboarding@resend.dev>");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEmail({
      to: "kiter@example.com",
      subject: "hi",
      html: "<p>hi</p>",
    });

    expect(result).toEqual({ ok: false, error: RESEND_FROM_TEST_DOMAIN_ERROR });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts the configured from address", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_FROM", "The Wind Market <noreply@thewindmarket.com>");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "re_ok" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEmail({
      to: "kiter@example.com",
      subject: "hi",
      html: "<p>hi</p>",
      text: "hi",
    });

    expect(result).toEqual({ ok: true, id: "re_ok" });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
      from: string;
      to: string[];
    };
    expect(body.from).toBe("The Wind Market <noreply@thewindmarket.com>");
    expect(body.to).toEqual(["kiter@example.com"]);
  });
});
