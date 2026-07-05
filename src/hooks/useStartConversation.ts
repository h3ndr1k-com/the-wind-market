"use client";

import { useCallback } from "react";

// Find-or-create the 1:1 conversation with a target rider. Returns the
// conversation id for router.push into the thread.
export function useStartConversation() {
  return useCallback(async (targetUserId: string): Promise<string> => {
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
    return json.data.id as string;
  }, []);
}
