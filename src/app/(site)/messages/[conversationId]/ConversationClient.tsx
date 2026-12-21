"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { UserAvatar } from "@/components/community/user-avatar";
import { useMessages } from "@/hooks/useMessages";
import { useProfile } from "@/hooks/useProfile";
import {
  conversationViewerId,
  isOwnMessage,
  messageBubbleClass,
  messageBubbleRowClass,
} from "@/lib/conversation-viewer";
import { respondErrorMessage, sendErrorMessage } from "@/lib/message-errors";
import {
  MESSAGE_REQUEST_EMAIL_NOTICE_KEY,
  messageRequestEmailNotice,
  storeMessageRequestEmailNotice,
} from "@/lib/message-request-email-notice";
import { useStartConversation } from "@/hooks/useStartConversation";

function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ConversationClient({ conversationId }: { conversationId: string }) {
  const { user, mounted } = useProfile();
  const {
    conversation,
    otherParticipant,
    isRequest,
    iAmRequester,
    messages,
    loading,
    error,
    sendMessage,
    markRead,
    accept,
    decline,
    viewerUserId,
  } = useMessages(conversationId);

  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [respondError, setRespondError] = useState<string | null>(null);
  const [responding, setResponding] = useState(false);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [resendingEmail, setResendingEmail] = useState(false);
  const startConversation = useStartConversation();
  const bottomRef = useRef<HTMLDivElement>(null);

  const status = conversation?.status;
  const otherName = otherParticipant?.displayName ?? "Rider";
  const pendingRequester = status === "pending" && iAmRequester;
  // Requester may send the opening message while pending; after that the
  // composer stays disabled with an explicit waiting reason (not a silent box).
  const canSendOpening = pendingRequester && messages.length === 0;
  const composerDisabled =
    status === "declined" ||
    (status === "pending" && !iAmRequester) ||
    (pendingRequester && !canSendOpening);
  const mineId =
    viewerUserId ??
    user?.id ??
    (conversation ? conversationViewerId(conversation, iAmRequester) : undefined);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  useEffect(() => {
    try {
      const notice = sessionStorage.getItem(MESSAGE_REQUEST_EMAIL_NOTICE_KEY);
      if (notice) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot read of a sessionStorage notice after mount; sessionStorage is not available during SSR.
        setEmailNotice(notice);
        sessionStorage.removeItem(MESSAGE_REQUEST_EMAIL_NOTICE_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  async function onResendRequestEmail() {
    const targetId = otherParticipant?.userId;
    if (!targetId || resendingEmail) return;
    setResendingEmail(true);
    setEmailNotice(null);
    try {
      const result = await startConversation(targetId);
      const notice = messageRequestEmailNotice({
        emailSent: result.emailSent,
        emailError: result.emailError,
      });
      storeMessageRequestEmailNotice(result);
      setEmailNotice(notice);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "send_failed";
      setEmailNotice(
        msg === "rate_limited"
          ? "Slow down a little — try again in a minute."
          : "Couldn't send the reminder email. Try again.",
      );
    } finally {
      setResendingEmail(false);
    }
  }

  // Clear the other side's unread state on open, on focus, and whenever a
  // new message arrives while the thread is visible.
  useEffect(() => {
    if (!conversation) return;
    markRead();
    const onFocus = () => markRead();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [conversation, messages.length, markRead]);

  async function onSend() {
    const body = draft.trim();
    if (!body) return;
    setDraft("");
    setSendError(null);
    try {
      await sendMessage(body);
    } catch (err) {
      setDraft(body);
      setSendError(sendErrorMessage(err));
    }
  }

  async function onRespond(action: "accept" | "decline") {
    if (responding) return;
    setResponding(true);
    setRespondError(null);
    try {
      if (action === "accept") await accept();
      else await decline();
    } catch (err) {
      setRespondError(respondErrorMessage(err));
    } finally {
      setResponding(false);
    }
  }

  const loadErrorCopy =
    error === "auth_unconfigured"
      ? "Messaging isn't available right now (auth isn't configured)."
      : error === "not_authenticated" || (mounted && !user)
        ? "Sign in to view this conversation."
        : "Couldn't load this conversation.";

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="messages" />

      <main className="pt-24 pb-32 flex-1 px-4 sm:px-6 flex flex-col">
        <div className="max-w-2xl mx-auto w-full flex flex-col flex-1">
          {/* Thread header */}
          <div className="flex items-center gap-3 pb-4 border-b border-outline-variant/20 mb-4">
            <Link
              href="/messages"
              aria-label="Back to messages"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-on-surface-variant hover:text-primary active:bg-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined">arrow_back</span>
            </Link>
            {otherParticipant && (
              <Link
                href={`/riders/${otherParticipant.userId}`}
                className="flex items-center gap-3 min-w-0"
              >
                <UserAvatar
                  name={otherName}
                  url={otherParticipant.avatarUrl ?? undefined}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="font-bold text-sm text-on-surface truncate">{otherName}</p>
                  {otherParticipant.homeBase && (
                    <p className="text-[11px] text-on-surface-variant/60 truncate">
                      {otherParticipant.homeBase}
                    </p>
                  )}
                </div>
              </Link>
            )}
          </div>

          {emailNotice && (
            <p className="text-xs text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-2 mb-4">
              {emailNotice}
            </p>
          )}

          {loading && (
            <div className="flex-1 flex items-center justify-center">
              <p className="text-sm text-on-surface-variant/60">Loading…</p>
            </div>
          )}

          {!loading && (error || (mounted && !user)) && (
            <div className="flex-1 flex items-center justify-center">
              <div className="glass-card rounded-2xl p-8 text-center">
                <p className="text-sm text-on-surface-variant">{loadErrorCopy}</p>
                <Link
                  href="/messages"
                  className="inline-block mt-4 text-sm text-primary hover:underline"
                >
                  Back to messages
                </Link>
              </div>
            </div>
          )}

          {!loading && !error && conversation && (
            <>
              {/* Request context banner — unmistakable pending vs accepted */}
              {pendingRequester && (
                <div
                  role="status"
                  className="rounded-xl border border-tertiary/40 bg-tertiary/15 px-4 py-3 mb-4"
                >
                  <p className="text-sm font-medium text-on-surface">
                    Waiting for {otherName} to accept
                  </p>
                  <p className="text-xs text-on-surface-variant mt-1">
                    {messages.length === 0
                      ? `Send a short hello to open the request. They'll need to accept before you can keep chatting.`
                      : `Your request is pending. Messaging stays locked until they Accept.`}
                  </p>
                  {otherParticipant?.userId && (
                    <button
                      type="button"
                      onClick={onResendRequestEmail}
                      disabled={resendingEmail}
                      className="mt-3 text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    >
                      {resendingEmail ? "Sending reminder…" : "Resend request email"}
                    </button>
                  )}
                </div>
              )}

              {status === "accepted" && (
                <p className="sr-only" role="status">
                  Conversation accepted — you can message freely.
                </p>
              )}

              {/* Bubbles */}
              <div className="flex-1 flex flex-col gap-2 overflow-y-auto">
                {messages.length === 0 && (
                  <p className="text-center text-xs text-on-surface-variant/50 py-8">
                    {iAmRequester
                      ? `Say hi to ${otherName} — your first message opens the request.`
                      : "No messages yet."}
                  </p>
                )}
                {messages.map((msg) => {
                  const mine = isOwnMessage(msg, mineId, otherParticipant?.userId);
                  return (
                    <div
                      key={msg.id}
                      data-mine={mine ? "true" : "false"}
                      className={messageBubbleRowClass(mine)}
                    >
                      <div className={messageBubbleClass(mine)}>
                        <p className="text-sm whitespace-pre-wrap break-words">{msg.body}</p>
                        <p
                          className={`text-[10px] mt-1 ${mine ? "text-on-primary/60" : "text-on-surface-variant/50"}`}
                        >
                          {formatTime(msg.createdAt)}
                          {mine && msg.readAt && " · Read"}
                        </p>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {/* Composer / request response */}
              <div className="sticky bottom-24 md:bottom-4 mt-4">
                {isRequest ? (
                  <div className="glass-card rounded-2xl p-4">
                    <p className="text-sm font-medium text-on-surface mb-1">
                      Message request
                    </p>
                    <p className="text-xs text-on-surface-variant mb-3">
                      {otherName} wants to message you. Accept to start chatting, or Decline to close the request.
                    </p>
                    {respondError && (
                      <p className="text-xs text-error mb-3" role="alert">
                        {respondError}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onRespond("accept")}
                        disabled={responding}
                        className="flex-1 px-4 py-2.5 rounded-full bg-primary text-on-primary text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => onRespond("decline")}
                        disabled={responding}
                        className="flex-1 px-4 py-2.5 rounded-full bg-surface-container-high text-on-surface-variant text-sm font-medium hover:bg-error/15 hover:text-error transition-colors disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ) : status === "declined" ? (
                  <div className="glass-card rounded-2xl p-4 text-center">
                    <p className="text-xs text-on-surface-variant/60">
                      This conversation is closed.
                    </p>
                  </div>
                ) : pendingRequester && !canSendOpening ? (
                  <div className="glass-card rounded-2xl p-4" role="status">
                    <p className="text-sm text-on-surface">
                      Waiting for {otherName} to accept
                    </p>
                    <p className="text-xs text-on-surface-variant mt-1">
                      Composer is locked until they Accept your request.
                    </p>
                  </div>
                ) : (
                  <div className="glass-card rounded-2xl p-2 flex items-end gap-2">
                    <textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          onSend();
                        }
                      }}
                      placeholder={
                        canSendOpening
                          ? `Say hi to ${otherName}…`
                          : `Message ${otherName}…`
                      }
                      rows={1}
                      disabled={composerDisabled}
                      aria-disabled={composerDisabled}
                      className="flex-1 resize-none bg-transparent text-sm text-on-surface placeholder:text-on-surface-variant/50 px-3 py-2.5 focus:outline-none max-h-32 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={onSend}
                      disabled={!draft.trim() || composerDisabled}
                      aria-label="Send message"
                      className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-primary text-on-primary hover:bg-primary/90 transition-colors disabled:opacity-40 shrink-0"
                    >
                      <span className="material-symbols-outlined text-[20px]">send</span>
                    </button>
                  </div>
                )}
                {sendError && (
                  <p className="text-xs text-error mt-2 px-2" role="alert">
                    {sendError}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </main>

      <BottomNav />
    </div>
  );
}
