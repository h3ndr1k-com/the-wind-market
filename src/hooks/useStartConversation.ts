"use client";

import { useCallback } from "react";

export type StartConversationResult = {
  conversationId: string;
  emailSent?: boolean;
  emailError?: string;
};

// Find-or-create the 1:1 conversation with a target rider. Returns the
// conversation id for router.push into the thread.
export function useStartConversation() {
  return useCallback(async (targetUserId: string): Promise<StartConversationResult> => {
    const res = await fetch("/api/messages/conversations", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error ?? `HTTP ${res.status}`);
    }
    return {
      conversationId: json.data.id as string,
      emailSent: typeof json.emailSent === "boolean" ? json.emailSent : undefined,
      emailError: typeof json.emailError === "string" ? json.emailError : undefined,
    };
  }, []);
}
