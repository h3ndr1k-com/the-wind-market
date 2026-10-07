"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useProfile } from "@/hooks/useProfile";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { totalInboxBadge } from "@/lib/inbox-badge";
import type { ConversationSummary } from "@/types";

// Total unread across the user's conversations, for the nav badges.
//
// TopNav and BottomNav both mount this hook on every page, so the fetch and
// the realtime channel live at module scope behind a refcount — two hook
// instances share one subscription. (Two instances each calling
// supabase.channel("unread:<id>") would get the SAME topic back and the
// second .on() after subscribe() throws.)

let count = 0;
let channel: RealtimeChannel | null = null;
let channelUserId: string | null = null;
let refs = 0;
const listeners = new Set<() => void>();

function emit(next: number) {
  count = next;
  for (const fn of listeners) fn();
}

function subscribeStore(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function getSnapshot() {
  return count;
}

async function refetch() {
  try {
    const res = await fetchWithTimeout("/api/messages/conversations", {
      credentials: "include",
    });
    if (!res.ok) return;
    const json = await res.json();
    const total = totalInboxBadge((json.data ?? []) as ConversationSummary[]);
    emit(total);
  } catch {
    // badge is a decoration — never surface errors (incl. timeout)
  }
}

function acquire(userId: string) {
  refs++;
  if (channel && channelUserId === userId) return;

  const supabase = createBrowserSupabaseClient();
  if (!supabase) return;
  if (channel) supabase.removeChannel(channel);
  channelUserId = userId;
  channel = supabase
    .channel(`unread:${userId}`)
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
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "messages" },
      () => refetch(),
    )
    .subscribe((status) => {
      // Initial load rides the subscribe callback: the count is only
      // trustworthy once the stream is live, and realtime-unavailable
      // still gets one fetch plus a focus-refresh fallback.
      if (status === "SUBSCRIBED") {
        refetch();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        refetch();
        window.addEventListener("focus", refetch, { once: true });
      }
    });
}

function release() {
  refs--;
  if (refs > 0 || !channel) return;
  createBrowserSupabaseClient()?.removeChannel(channel);
  channel = null;
  channelUserId = null;
  emit(0);
}

export function useUnreadCount() {
  const { user, mounted } = useProfile();
  const unread = useSyncExternalStore(subscribeStore, getSnapshot, () => 0);

  useEffect(() => {
    if (!mounted || !user) return;
    acquire(user.id);
    return release;
  }, [mounted, user]);

  return unread;
}
