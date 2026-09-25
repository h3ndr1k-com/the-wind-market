import { describe, expect, it } from "vitest";
import { conversationViewerId, isOwnMessage } from "./conversation-viewer";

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
  it("treats matching sender as mine and null viewer as other", () => {
    expect(isOwnMessage({ senderId: "aaa" }, "aaa")).toBe(true);
    expect(isOwnMessage({ senderId: "bbb" }, "aaa")).toBe(false);
    expect(isOwnMessage({ senderId: "aaa" }, null)).toBe(false);
    expect(isOwnMessage({ senderId: "aaa" }, undefined)).toBe(false);
  });
});
