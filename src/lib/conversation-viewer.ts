import type { Conversation, Message } from "@/types";

export function conversationViewerId(
  conversation: Pick<Conversation, "userA" | "userB" | "initiatedBy">,
  iAmRequester: boolean,
): string {
  if (iAmRequester) return conversation.initiatedBy;
  return conversation.userA === conversation.initiatedBy
    ? conversation.userB
    : conversation.userA;
}

export function isOwnMessage(
  message: Pick<Message, "senderId">,
  viewerId: string | null | undefined,
): boolean {
  return Boolean(viewerId) && message.senderId === viewerId;
}
