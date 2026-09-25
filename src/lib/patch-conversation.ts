import type { Conversation } from "@/types";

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

export function respondErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  if (!msg || msg === "failed") {
    return "Couldn't update the request. Try again.";
  }
  return `Couldn't update the request (${msg}). Try again.`;
}
