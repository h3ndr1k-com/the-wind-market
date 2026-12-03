"use client";

import { useCallback, useEffect, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useProfile } from "@/hooks/useProfile";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import type { ConversationSummary } from "@/types";

export function useConversations(eager = false) {
  const { user, mounted } = useProfile();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    try {
      const res = await fetchWithTimeout("/api/messages/conversations", {
        credentials: "include",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const json = await res.json();
      setConversations((json.data ?? []) as ConversationSummary[]);
      setError(null);
    } catch (err) {
      const timedOut =
        err instanceof DOMException && err.name === "TimeoutError";
      setError(
        timedOut
          ? "Messages took too long to load. Try again."
          : err instanceof Error
            ? err.message
            : "fetch_failed",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount / sign-in; refetch sets loading before it awaits.
    if (eager) void refetch();
  }, [eager, refetch]);

  useEffect(() => {
    if (!mounted) return;
    if (!user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount / sign-in; refetch sets loading before it awaits.
      if (!eager) setLoading(false);
      return;
    }
    if (!eager) void refetch();

    // Realtime streams honor RLS SELECT, so this only fires for the user's
    // own conversations. Refetch instead of patching — the inbox is small
    // and the summary shape (unread counts, other profile) is server-built.
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;
    const channel = supabase
      .channel(`inbox:${user.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        () => refetch(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "conversations" },
        () => refetch(),
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR") {
          window.addEventListener("focus", refetch, { once: true });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [mounted, user, refetch, eager]);

  return { conversations, loading, error, refetch };
}
