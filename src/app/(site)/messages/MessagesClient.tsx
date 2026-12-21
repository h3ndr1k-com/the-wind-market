"use client";

import Link from "next/link";
import { useState } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { UserAvatar } from "@/components/community/user-avatar";
import { useConversations } from "@/hooks/useConversations";
import {
  patchConversationStatus,
  respondErrorMessage,
} from "@/lib/patch-conversation";
import type { ConversationSummary } from "@/types";

function getRelativeTime(timestamp: string): string {
  const now = new Date();
  const date = new Date(timestamp);
  const diffMins = Math.floor((now.getTime() - date.getTime()) / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffMins < 60) return `${Math.max(0, diffMins)}m`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function ConversationRow({
  summary,
  onRespond,
  respondingId,
}: {
  summary: ConversationSummary;
  onRespond?: (id: string, action: "accept" | "decline") => void;
  respondingId?: string | null;
}) {
  const { conversation, otherParticipant, unreadCount, isRequest } = summary;
  const name = otherParticipant.displayName ?? "Rider";

  return (
    <div className="glass-card rounded-2xl p-4 hover:bg-surface-container-high/30 transition-all duration-300">
      <Link href={`/messages/${conversation.id}`} className="flex items-center gap-3">
        <UserAvatar name={name} url={otherParticipant.avatarUrl ?? undefined} size="lg" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-sm truncate ${unreadCount > 0 ? "font-bold text-on-surface" : "font-medium text-on-surface"}`}
            >
              {name}
            </span>
            {conversation.lastMessageAt && (
              <span className="text-[10px] text-on-surface-variant/60 shrink-0">
                {getRelativeTime(conversation.lastMessageAt)}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <p
              className={`text-xs truncate ${unreadCount > 0 ? "text-on-surface font-medium" : "text-on-surface-variant/70"}`}
            >
              {summary.iAmRequester && conversation.status === "pending"
                ? "Request sent — waiting for a reply"
                : (conversation.lastMessagePreview ?? "New conversation")}
            </p>
            {unreadCount > 0 && (
              <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-primary text-on-primary text-[10px] font-bold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </div>
        </div>
      </Link>

      {isRequest && onRespond && (
        <div className="flex items-center gap-2 mt-3 pl-[60px]">
          <button
            type="button"
            onClick={() => onRespond(conversation.id, "accept")}
            disabled={respondingId === conversation.id}
            className="px-4 py-1.5 rounded-full bg-primary text-on-primary text-xs font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            Accept
          </button>
          <button
            type="button"
            onClick={() => onRespond(conversation.id, "decline")}
            disabled={respondingId === conversation.id}
            className="px-4 py-1.5 rounded-full bg-surface-container-high text-on-surface-variant text-xs font-medium hover:bg-error/15 hover:text-error transition-colors disabled:opacity-50"
          >
            Decline
          </button>
        </div>
      )}
    </div>
  );
}

export function MessagesClient() {
  const { conversations, loading, error, refetch } = useConversations(true);
  const [respondError, setRespondError] = useState<string | null>(null);
  const [respondingId, setRespondingId] = useState<string | null>(null);

  const chats = conversations.filter((c) => c.conversation.status === "accepted");
  const requests = conversations.filter((c) => c.isRequest);
  const sentRequests = conversations.filter(
    (c) => c.iAmRequester && c.conversation.status === "pending",
  );

  async function onRespond(id: string, action: "accept" | "decline") {
    if (respondingId) return;
    setRespondError(null);
    setRespondingId(id);
    try {
      await patchConversationStatus(id, action);
      await refetch();
    } catch (err) {
      setRespondError(respondErrorMessage(err));
      await refetch();
    } finally {
      setRespondingId(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="messages" />

      <main className="pt-24 pb-32 flex-1 px-6">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-2xl font-bold text-on-surface mb-6">Messages</h1>

          {loading && (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="glass-card rounded-2xl p-4 animate-pulse">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-surface-container-high" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-32 bg-surface-container-high rounded" />
                      <div className="h-2.5 w-48 bg-surface-container-high rounded" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && error && (
            <div className="glass-card rounded-2xl p-8 text-center">
              <p className="text-sm text-on-surface-variant">Couldn&apos;t load your messages.</p>
              <button
                type="button"
                onClick={() => refetch()}
                className="mt-4 text-sm text-primary hover:underline"
              >
                Try again
              </button>
            </div>
          )}

          {!loading && !error && (
            <>
              {respondError && (
                <p className="text-xs text-error mb-3">{respondError}</p>
              )}

              {requests.length > 0 && (
                <section className="mb-8">
                  <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
                    Requests
                  </h2>
                  <div className="space-y-3">
                    {requests.map((s) => (
                      <ConversationRow
                        key={s.conversation.id}
                        summary={s}
                        onRespond={onRespond}
                        respondingId={respondingId}
                      />
                    ))}
                  </div>
                </section>
              )}

              {(chats.length > 0 || sentRequests.length > 0) && (
                <section>
                  {requests.length > 0 && (
                    <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
                      Chats
                    </h2>
                  )}
                  <div className="space-y-3">
                    {chats.map((s) => (
                      <ConversationRow key={s.conversation.id} summary={s} />
                    ))}
                    {sentRequests.map((s) => (
                      <ConversationRow key={s.conversation.id} summary={s} />
                    ))}
                  </div>
                </section>
              )}

              {conversations.length === 0 && (
                <div className="glass-card rounded-2xl p-8 text-center">
                  <span className="material-symbols-outlined text-3xl text-on-surface-variant/40">
                    forum
                  </span>
                  <p className="text-sm text-on-surface-variant mt-3">
                    No conversations yet — visit a rider&apos;s profile to say hi.
                  </p>
                  <Link
                    href="/community"
                    className="inline-block mt-4 px-4 py-2 rounded-full bg-primary text-on-primary text-sm font-medium hover:bg-primary/90 transition-colors"
                  >
                    Find riders
                  </Link>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <Footer />
      <BottomNav />
    </div>
  );
}
