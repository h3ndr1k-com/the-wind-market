import { describe, expect, it } from "vitest";
import {
  conversationViewerId,
  isOwnMessage,
  messageBubbleClass,
  messageBubbleRowClass,
  messageSenderId,
} from "./conversation-viewer";

const convo = {
  userA: "aaa",
  userB: "bbb",
  initiatedBy: "aaa",
};

describe("conversationViewerId", () => {
  it("returns the initiator when the viewer is the requester", () => {
    expect(conversationViewerId(convo, true)).toBe("aaa");
  });

  it("returns the other participant when the viewer is the recipient", () => {
    expect(conversationViewerId(convo, false)).toBe("bbb");
  });
});

describe("isOwnMessage", () => {
  const me = "11111111-1111-4111-8111-111111111111";
  const them = "22222222-2222-4222-8222-222222222222";

  it("treats matching sender as mine and null viewer as other", () => {
    expect(isOwnMessage({ senderId: "aaa" }, "aaa")).toBe(true);
    expect(isOwnMessage({ senderId: "bbb" }, "aaa")).toBe(false);
    expect(isOwnMessage({ senderId: "aaa" }, null)).toBe(false);
    expect(isOwnMessage({ senderId: "aaa" }, undefined)).toBe(false);
  });

  it("uses the other rider as the source of truth in a 1:1 thread", () => {
    expect(isOwnMessage({ senderId: me }, me, them)).toBe(true);
    expect(isOwnMessage({ senderId: them }, me, them)).toBe(false);
  });

  it("still splits sides if the viewer id is missing or swapped", () => {
    expect(isOwnMessage({ senderId: me }, null, them)).toBe(true);
    expect(isOwnMessage({ senderId: them }, null, them)).toBe(false);
    expect(isOwnMessage({ senderId: me }, them, them)).toBe(true);
    expect(isOwnMessage({ senderId: them }, them, them)).toBe(false);
  });

  it("reads snake_case sender_id from realtime/PostgREST payloads", () => {
    expect(messageSenderId({ sender_id: them })).toBe(them);
    expect(isOwnMessage({ sender_id: them } as { sender_id: string }, me, them)).toBe(
      false,
    );
    expect(isOwnMessage({ sender_id: me } as { sender_id: string }, me, them)).toBe(
      true,
    );
  });

  it("compares ids case-insensitively", () => {
    expect(isOwnMessage({ senderId: them.toUpperCase() }, me, them)).toBe(false);
    expect(isOwnMessage({ senderId: me.toUpperCase() }, me, them)).toBe(true);
  });
});

describe("message bubble classes", () => {
  it("pins own bubbles to the right and theirs to the left", () => {
    expect(messageBubbleRowClass(true)).toContain("justify-end");
    expect(messageBubbleRowClass(false)).toContain("justify-start");
    expect(messageBubbleClass(true)).toContain("ml-auto");
    expect(messageBubbleClass(true)).toContain("bg-primary");
    expect(messageBubbleClass(false)).toContain("mr-auto");
    expect(messageBubbleClass(false)).toContain("bg-surface-container");
  });
});
