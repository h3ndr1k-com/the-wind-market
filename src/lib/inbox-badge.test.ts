import { describe, expect, it } from "vitest";
import { inboxBadgeCount, totalInboxBadge } from "./inbox-badge";

describe("inboxBadgeCount", () => {
  it("counts unread in accepted chats", () => {
    expect(inboxBadgeCount({ unreadCount: 3, isRequest: false })).toBe(3);
    expect(inboxBadgeCount({ unreadCount: 0, isRequest: false })).toBe(0);
  });

  it("shows a badge for incoming requests even with zero unread", () => {
    expect(inboxBadgeCount({ unreadCount: 0, isRequest: true })).toBe(1);
  });

  it("does not double-count a request that already has unread messages", () => {
    expect(inboxBadgeCount({ unreadCount: 2, isRequest: true })).toBe(2);
  });
});

describe("totalInboxBadge", () => {
  it("sums requests and unread", () => {
    expect(
      totalInboxBadge([
        { unreadCount: 0, isRequest: true },
        { unreadCount: 4, isRequest: false },
        { unreadCount: 1, isRequest: true },
      ]),
    ).toBe(6);
  });
});
