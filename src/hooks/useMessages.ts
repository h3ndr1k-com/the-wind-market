"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { conversationViewerId, messageSenderId } from "@/lib/conversation-viewer";
import { patchConversationStatus } from "@/lib/patch-conversation";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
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
  viewerUserId: string;
}

interface MessageRealtimeRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

function fromRealtimeRow(row: MessageRealtimeRow & { senderId?: string }): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: messageSenderId(row) || row.sender_id,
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
  const seenIds = useRef(new Set<string>());
  const detailRef = useRef<ConversationDetail | null>(null);
  // Mirror the latest detail for event/realtime callbacks after commit, not
  // during render (refs must not be written while rendering).
  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);

  const appendMessage = useCallback((msg: Message) => {
    if (seenIds.current.has(msg.id)) return;
    seenIds.current.add(msg.id);
    setMessages((prev) => [...prev, msg]);
  }, []);

  const refetch = useCallback(async () => {
    try {
      const [detailRes, messagesRes] = await Promise.all([
        fetchWithTimeout(`/api/messages/conversations/${conversationId}`, {
          credentials: "include",
        }),
        fetchWithTimeout(
          `/api/messages/conversations/${conversationId}/messages`,
          { credentials: "include" },
        ),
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
      const list = ((messagesJson.data ?? []) as Array<Message & { sender_id?: string }>)
        .map((row) => ({
          ...row,
          senderId: messageSenderId(row) || row.senderId,
        }))
        .slice()
        .reverse();
      seenIds.current = new Set(list.map((m) => m.id));
      setDetail(detailJson.data as ConversationDetail);
      setMessages(list);
      setError(null);
    } catch (err) {
      const timedOut =
        err instanceof DOMException && err.name === "TimeoutError";
      setError(
        timedOut
          ? "This chat took too long to load. Try again."
          : err instanceof Error
            ? err.message
            : "fetch_failed",
      );
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!mounted) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount / conversation change; refetch sets loading before it awaits.
    void refetch();
  }, [mounted, conversationId, refetch]);

  useEffect(() => {
    const onFocus = () => {
      void refetch();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refetch]);

  useEffect(() => {
    if (!mounted) return;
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
  }, [mounted, user?.id, conversationId, refetch, appendMessage]);

  const viewerUserId =
    detail?.viewerUserId ??
    user?.id ??
    (detail
      ? conversationViewerId(detail.conversation, detail.iAmRequester)
      : undefined);

  const sendMessage = useCallback(
    async (body: string) => {
      const senderId = detailRef.current?.viewerUserId ?? user?.id;
      const tempId = `temp:${crypto.randomUUID()}`;
      const optimistic: Message | null = senderId
        ? {
            id: tempId,
            conversationId,
            senderId,
            body,
            readAt: null,
            createdAt: new Date().toISOString(),
          }
        : null;
      if (optimistic) {
        seenIds.current.add(tempId);
        setMessages((prev) => [...prev, optimistic]);
      }
      try {
        const res = await fetch(`/api/messages/conversations/${conversationId}/messages`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          const errCode = json.error ?? `HTTP ${res.status}`;
          if (errCode === "not_allowed") {
            await refetch();
            const retry = await fetch(`/api/messages/conversations/${conversationId}/messages`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ body }),
            });
            const retryJson = await retry.json().catch(() => ({}));
            if (!retry.ok) {
              throw new Error(retryJson.error ?? `HTTP ${retry.status}`);
            }
            const retried = retryJson.data as Message;
            seenIds.current.add(retried.id);
            setMessages((prev) => {
              const withoutTemp = prev.filter((m) => m.id !== tempId);
              if (withoutTemp.some((m) => m.id === retried.id)) return withoutTemp;
              return [...withoutTemp, retried];
            });
            seenIds.current.delete(tempId);
            return;
          }
          throw new Error(errCode);
        }
        const real = json.data as Message;
        seenIds.current.add(real.id);
        setMessages((prev) => {
          const withoutTemp = prev.filter((m) => m.id !== tempId);
          if (withoutTemp.some((m) => m.id === real.id)) return withoutTemp;
          return [...withoutTemp, real];
        });
        seenIds.current.delete(tempId);
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        seenIds.current.delete(tempId);
        throw err;
      }
    },
    [conversationId, user?.id, refetch],
  );

  const markRead = useCallback(async () => {
    await fetch(`/api/messages/conversations/${conversationId}/messages`, {
      method: "PATCH",
      credentials: "include",
    }).catch(() => {});
  }, [conversationId]);

  const respond = useCallback(
    async (action: "accept" | "decline") => {
      const snapshot = detailRef.current;
      const nextStatus = action === "accept" ? "accepted" : "declined";
      if (snapshot) {
        setDetail({
          ...snapshot,
          conversation: { ...snapshot.conversation, status: nextStatus },
          isRequest: false,
        });
      }
      try {
        const conversation = await patchConversationStatus(conversationId, action);
        setDetail((prev) =>
          prev ? { ...prev, conversation, isRequest: false } : prev,
        );
        await refetch();
      } catch (err) {
        await refetch();
        throw err;
      }
    },
    [conversationId, refetch],
  );

  return {
    conversation: detail?.conversation ?? null,
    otherParticipant: detail?.otherParticipant ?? null,
    isRequest: detail?.isRequest ?? false,
    iAmRequester: detail?.iAmRequester ?? false,
    viewerUserId,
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
