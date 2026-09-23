"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useProfile } from "@/hooks/useProfile";
import type {
  Conversation,
  ConversationStatus,
  Message,
  PublicProfile,
} from "@/types";

interface ConversationDetail {
  conversation: Conversation;
  otherParticipant: PublicProfile;
  isRequest: boolean;
  iAmRequester: boolean;
}

interface MessageRealtimeRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

function fromRealtimeRow(row: MessageRealtimeRow): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    body: row.body,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export function useMessages(conversationId: string) {
  const { user, mounted } = useProfile();
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Ids we appended optimistically from our own POST response — the realtime
  // INSERT echo for those must not double-append.
  const seenIds = useRef(new Set<string>());

  const appendMessage = useCallback((msg: Message) => {
    if (seenIds.current.has(msg.id)) return;
    seenIds.current.add(msg.id);
    setMessages((prev) => [...prev, msg]);
  }, []);

  const refetch = useCallback(async () => {
    try {
      const [detailRes, messagesRes] = await Promise.all([
        fetch(`/api/messages/conversations/${conversationId}`, { credentials: "include" }),
        fetch(`/api/messages/conversations/${conversationId}/messages`, { credentials: "include" }),
      ]);
      if (!detailRes.ok) {
        const body = await detailRes.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${detailRes.status}`);
      }
      if (!messagesRes.ok) {
        const body = await messagesRes.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${messagesRes.status}`);
      }
      const detailJson = await detailRes.json();
      const messagesJson = await messagesRes.json();
      const list = ((messagesJson.data ?? []) as Message[]).slice().reverse(); // API is newest-first
      seenIds.current = new Set(list.map((m) => m.id));
      setDetail(detailJson.data as ConversationDetail);
      setMessages(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "fetch_failed");
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!mounted) return;
    if (!user) {
      setLoading(false);
      return;
    }
    refetch();

    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;
    const channel = supabase
      .channel(`messages:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => appendMessage(fromRealtimeRow(payload.new as MessageRealtimeRow)),
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as MessageRealtimeRow;
          setMessages((prev) =>
            prev.map((m) => (m.id === row.id ? { ...m, readAt: row.read_at } : m)),
          );
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "conversations",
          filter: `id=eq.${conversationId}`,
        },
        (payload) => {
          const status = (payload.new as { status: ConversationStatus }).status;
          setDetail((prev) =>
            prev
              ? {
                  ...prev,
                  conversation: { ...prev.conversation, status },
                  isRequest: status === "pending" && !prev.iAmRequester,
                }
              : prev,
          );
        },
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR") {
          window.addEventListener("focus", refetch, { once: true });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [mounted, user, conversationId, refetch, appendMessage]);

  const sendMessage = useCallback(
    async (body: string) => {
      const res = await fetch(`/api/messages/conversations/${conversationId}/messages`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      appendMessage(json.data as Message); // optimistic; realtime echo dedupes
    },
    [conversationId, appendMessage],
  );

  const markRead = useCallback(async () => {
    await fetch(`/api/messages/conversations/${conversationId}/messages`, {
      method: "PATCH",
      credentials: "include",
    }).catch(() => {});
  }, [conversationId]);

  const respond = useCallback(
    async (action: "accept" | "decline") => {
      const res = await fetch(`/api/messages/conversations/${conversationId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      const conversation = json.data as Conversation;
      setDetail((prev) =>
        prev ? { ...prev, conversation, isRequest: false } : prev,
      );
    },
    [conversationId],
  );

  return {
    conversation: detail?.conversation ?? null,
    otherParticipant: detail?.otherParticipant ?? null,
    isRequest: detail?.isRequest ?? false,
    iAmRequester: detail?.iAmRequester ?? false,
    messages,
    loading,
    error,
    sendMessage,
    markRead,
    accept: () => respond("accept"),
    decline: () => respond("decline"),
    refetch,
  };
}
