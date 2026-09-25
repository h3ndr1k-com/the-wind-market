import { describe, expect, it } from "vitest";
import { renderMessageRequestEmail } from "./email";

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
