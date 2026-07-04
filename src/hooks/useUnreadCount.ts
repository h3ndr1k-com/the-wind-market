"use client";

import { useCallback, useEffect, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useProfile } from "@/hooks/useProfile";
import type { ConversationSummary } from "@/types";

// Total unread across the user's conversations, for the nav badge.
// Cheap: one summary fetch, then realtime INSERTs (RLS-scoped to own
// conversations) trigger a refetch.
export function useUnreadCount() {
  const { user, mounted } = useProfile();
  const [unread, setUnread] = useState(0);

  const refetch = useCallback(async () => {
    try {
      const res = await fetch("/api/messages/conversations", { credentials: "include" });
      if (!res.ok) return;
      const json = await res.json();
      const total = ((json.data ?? []) as ConversationSummary[]).reduce(
        (sum, c) => sum + c.unreadCount,
        0,
      );
      setUnread(total);
    } catch {
      // badge is a decoration — never surface errors
    }
  }, []);

  useEffect(() => {
    if (!mounted || !user) return;

    const supabase = createBrowserSupabaseClient();
    const channel = supabase
      .channel(`unread:${user.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        () => refetch(),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages" },
        () => refetch(),
      )
      .subscribe((status) => {
        // Initial load rides the subscribe callback: the count is only
        // trustworthy once the stream is live (no gap between fetch and
        // subscription), and realtime-unavailable still gets one fetch
        // plus a focus-refresh fallback.
        if (status === "SUBSCRIBED") {
          refetch();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          refetch();
          window.addEventListener("focus", refetch, { once: true });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [mounted, user, refetch]);

  return unread;
}
