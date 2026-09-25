import type { ConversationSummary } from "@/types";

type BadgeSource = Pick<ConversationSummary, "unreadCount" | "isRequest">;

/** Nav badge: unread messages, and at least 1 for an incoming pending request. */
export function inboxBadgeCount(c: BadgeSource): number {
  if (c.isRequest) return Math.max(c.unreadCount, 1);
  return c.unreadCount;
}

export function totalInboxBadge(items: BadgeSource[]): number {
  return items.reduce((sum, c) => sum + inboxBadgeCount(c), 0);
}
