import type { Conversation } from "@/types";

export { respondErrorMessage } from "@/lib/message-errors";

export async function patchConversationStatus(
  conversationId: string,
  action: "accept" | "decline",
): Promise<Conversation> {
  const res = await fetch(`/api/messages/conversations/${conversationId}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: string;
    detail?: string;
    data?: Conversation;
  };
  if (!res.ok) {
    const err = json.error ?? `HTTP ${res.status}`;
    const detail = json.detail ? `: ${json.detail}` : "";
    throw new Error(`${err}${detail}`);
  }
  return json.data as Conversation;
}
