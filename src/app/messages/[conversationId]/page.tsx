import type { Metadata } from "next";
import { ConversationClient } from "./ConversationClient";

export const metadata: Metadata = {
  title: "Conversation",
};

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ conversationId: string }>;
}) {
  const { conversationId } = await params;
  return <ConversationClient conversationId={conversationId} />;
}
