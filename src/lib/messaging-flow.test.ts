/**
 * End-to-end product rules for two kiters messaging:
 * start request → accept → exchange with left/right bubbles.
 * API routes are covered separately; this locks the client classification
 * that made every bubble stick to one side before #123.
 */
import { describe, expect, it } from "vitest";
import {
  isOwnMessage,
  messageBubbleClass,
  messageBubbleRowClass,
} from "@/lib/conversation-viewer";

const hendrik = "6a8b959c-436a-4702-a058-1292a9381f8e";
const hak = "e46e3e13-9fab-4e2e-8993-01d5ffa632ea";

describe("two-kiter messaging bubble sides", () => {
  it("after accept, each rider sees own messages on the right", () => {
    const hendrikHello = { senderId: hendrik };
    const hakReply = { senderId: hak };

    // Hendrik's view (other = Hak)
    expect(isOwnMessage(hendrikHello, hendrik, hak)).toBe(true);
    expect(isOwnMessage(hakReply, hendrik, hak)).toBe(false);
    expect(messageBubbleRowClass(true)).toContain("justify-end");
    expect(messageBubbleClass(true)).toContain("ml-auto");
    expect(messageBubbleClass(false)).toContain("mr-auto");

    // Hak's view (other = Hendrik)
    expect(isOwnMessage(hakReply, hak, hendrik)).toBe(true);
    expect(isOwnMessage(hendrikHello, hak, hendrik)).toBe(false);
  });

  it("still splits sides if viewer id is missing once the other rider is known", () => {
    expect(isOwnMessage({ senderId: hendrik }, null, hak)).toBe(true);
    expect(isOwnMessage({ senderId: hak }, null, hak)).toBe(false);
  });
});

/** Mirrors ConversationClient composer gate (pending recipient cannot send). */
function composerDisabled(opts: {
  status: "pending" | "accepted" | "declined";
  iAmRequester: boolean;
}): boolean {
  return opts.status === "declined" || (opts.status === "pending" && !opts.iAmRequester);
}

describe("request-to-accept send gates", () => {
  it("lets the requester compose while pending; blocks the recipient until accept", () => {
    expect(composerDisabled({ status: "pending", iAmRequester: true })).toBe(false);
    expect(composerDisabled({ status: "pending", iAmRequester: false })).toBe(true);
  });

  it("lets both sides compose once accepted", () => {
    expect(composerDisabled({ status: "accepted", iAmRequester: true })).toBe(false);
    expect(composerDisabled({ status: "accepted", iAmRequester: false })).toBe(false);
  });

  it("blocks both after decline", () => {
    expect(composerDisabled({ status: "declined", iAmRequester: true })).toBe(true);
    expect(composerDisabled({ status: "declined", iAmRequester: false })).toBe(true);
  });
});
