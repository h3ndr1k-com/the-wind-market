import { describe, expect, it } from "vitest";
import {
  conversationViewerId,
  isOwnMessage,
  messageBubbleRowClass,
} from "./conversation-viewer";
import type { Conversation, ConversationStatus } from "@/types";

/**
 * Pure start → accept → send classification (no Supabase).
 * Mirrors the request-to-accept RLS model: pending until recipient accepts.
 */
function startRequest(requesterId: string, recipientId: string): Conversation {
  const [userA, userB] = [requesterId, recipientId].sort();
  return {
    id: "convo-1",
    userA,
    userB,
    initiatedBy: requesterId,
    status: "pending",
    lastMessageAt: null,
    lastMessagePreview: null,
    lastMessageSenderId: null,
    createdAt: "2026-10-07T00:00:00.000Z",
    updatedAt: "2026-10-07T00:00:00.000Z",
  };
}

function acceptAsRecipient(conversation: Conversation, actorId: string): Conversation {
  const isRecipient =
    (actorId === conversation.userA || actorId === conversation.userB) &&
    actorId !== conversation.initiatedBy;
  if (!isRecipient || conversation.status !== "pending") {
    throw new Error("not_allowed");
  }
  return { ...conversation, status: "accepted" as ConversationStatus };
}

describe("message request flow (start → accept → send sides)", () => {
  const riderA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const riderB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  it("keeps pending until B accepts, then classifies A/B bubbles correctly", () => {
    const pending = startRequest(riderA, riderB);
    expect(pending.status).toBe("pending");
    expect(pending.initiatedBy).toBe(riderA);

    // A is requester; B sees a request
    expect(conversationViewerId(pending, true)).toBe(riderA);
    expect(conversationViewerId(pending, false)).toBe(riderB);
    const aIsRequester = pending.initiatedBy === riderA;
    const bSeesRequest = pending.status === "pending" && pending.initiatedBy !== riderB;
    expect(aIsRequester).toBe(true);
    expect(bSeesRequest).toBe(true);

    // B cannot be accepted by A
    expect(() => acceptAsRecipient(pending, riderA)).toThrow(/not_allowed/);

    const accepted = acceptAsRecipient(pending, riderB);
    expect(accepted.status).toBe("accepted");

    // After accept, both can send; sides stay opposite
    const fromA = { senderId: riderA };
    const fromB = { senderId: riderB };

    expect(isOwnMessage(fromA, riderA, riderB)).toBe(true);
    expect(isOwnMessage(fromB, riderA, riderB)).toBe(false);
    expect(messageBubbleRowClass(isOwnMessage(fromA, riderA, riderB))).toContain(
      "justify-end",
    );
    expect(messageBubbleRowClass(isOwnMessage(fromB, riderA, riderB))).toContain(
      "justify-start",
    );

    expect(isOwnMessage(fromB, riderB, riderA)).toBe(true);
    expect(isOwnMessage(fromA, riderB, riderA)).toBe(false);
    expect(messageBubbleRowClass(isOwnMessage(fromB, riderB, riderA))).toContain(
      "justify-end",
    );
    expect(messageBubbleRowClass(isOwnMessage(fromA, riderB, riderA))).toContain(
      "justify-start",
    );
  });
});
