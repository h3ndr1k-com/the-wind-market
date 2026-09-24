import { describe, expect, it } from "vitest";
import { renderMessageRequestEmail } from "./email";

describe("renderMessageRequestEmail", () => {
  it("includes accept URL and requester name in subject, html, and text", () => {
    const rendered = renderMessageRequestEmail({
      requesterName: "Hendrik Kaiser",
      acceptUrl: "https://www.thewindmarket.com/messages/abc-123",
    });
    expect(rendered.subject).toBe(
      "Hendrik Kaiser wants to message you on The Wind Market",
    );
    expect(rendered.html).toContain("Hendrik Kaiser wants to chat");
    expect(rendered.html).toContain(
      'href="https://www.thewindmarket.com/messages/abc-123"',
    );
    expect(rendered.html).toContain("Open community");
    expect(rendered.html.match(/Open community/g)?.length).toBe(1);
    expect(rendered.html).toContain('bgcolor="#2997ff"');
    expect(rendered.html).toContain('bgcolor="#0040dd"');
    expect(rendered.html).not.toContain("color:#0B57D0");
    expect(rendered.text).toContain("https://www.thewindmarket.com/messages/abc-123");
  });

  it("escapes requester names in HTML", () => {
    const rendered = renderMessageRequestEmail({
      requesterName: '<script>alert(1)</script>',
      acceptUrl: "https://www.thewindmarket.com/messages/x",
    });
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.subject).toContain("<script>");
  });
});
