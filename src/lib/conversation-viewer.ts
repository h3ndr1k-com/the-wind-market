import type { Conversation, Message } from "@/types";

export function normalizeUserId(id: string | null | undefined): string {
  return (id ?? "").trim().toLowerCase();
}

/** Accept camelCase (app) or snake_case (PostgREST / realtime payload). */
export function messageSenderId(
  message: Pick<Message, "senderId"> | { sender_id?: string; senderId?: string },
): string {
  const raw =
    "senderId" in message && message.senderId
      ? message.senderId
      : "sender_id" in message
        ? message.sender_id
        : undefined;
  return normalizeUserId(typeof raw === "string" ? raw : "");
}

export function conversationViewerId(
  conversation: Pick<Conversation, "userA" | "userB" | "initiatedBy">,
  iAmRequester: boolean,
): string {
  if (iAmRequester) return conversation.initiatedBy;
  return conversation.userA === conversation.initiatedBy
    ? conversation.userB
    : conversation.userA;
}

/**
 * 1:1 chat: if we know the other rider, their sends are never "mine".
 * That stays correct even when the viewer id from profile/auth is missing or
 * swapped. Falls back to viewer equality when the other id is unknown.
 */
export function isOwnMessage(
  message: Pick<Message, "senderId"> | { sender_id?: string; senderId?: string },
  viewerId: string | null | undefined,
  otherUserId?: string | null,
): boolean {
  const sender = messageSenderId(message);
  if (!sender) return false;
  const other = normalizeUserId(otherUserId ?? undefined);
  if (other) return sender !== other;
  const viewer = normalizeUserId(viewerId);
  return Boolean(viewer) && sender === viewer;
}

/** Tailwind classes for messenger-style own=right / other=left bubbles. */
export function messageBubbleRowClass(mine: boolean): string {
  return [
    "flex w-full max-w-full",
    mine ? "justify-end" : "justify-start",
  ].join(" ");
}

export function messageBubbleClass(mine: boolean): string {
  return [
    "max-w-[80%] w-fit rounded-2xl px-4 py-2.5",
    mine
      ? "ml-auto bg-primary text-on-primary rounded-br-md"
      : "mr-auto bg-surface-container text-on-surface rounded-bl-md",
  ].join(" ");
}
