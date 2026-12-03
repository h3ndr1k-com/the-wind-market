"use client";

import { useState, useRef, useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  WindAskResults,
  type WindAskResultsData,
} from "@/components/wind-ask-results";

interface ChatMessage {
  role: "assistant" | "user";
  text: string;
  ranking?: WindAskResultsData;
}

// Spot mode is auto-detected from the URL — when the user is on /spots/[slug],
// the API grounds answers in that spot's live forecast. Anywhere else, it runs
// in general catalog mode. The component takes no props; one mount in the root
// layout serves the whole app.
function getSpotIdFromPath(pathname: string | null): string | null {
  if (!pathname) return null;
  const m = pathname.match(/^\/spots\/([^\/?#]+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}

function getGreeting(spotId: string | null): string {
  if (spotId) {
    return `Hey! I'm Wind AI. I've got the live forecast for this spot — ask me about wind, water temp, kite size, the best days to ride, anything.`;
  }
  return `Hey! I'm Wind AI. Ask me about kite trips, spots, gear, or what to look for in a destination. On a spot page I'll grade today's wind for you.`;
}

export function WindTipPanel() {
  const pathname = usePathname();
  const spotId = getSpotIdFromPath(pathname);

  const [isExpanded, setIsExpanded] = useState(false);
  const [isHiddenByScroll, setIsHiddenByScroll] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    { role: "assistant", text: getGreeting(spotId) },
  ]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [lastRank, setLastRank] = useState<{
    spotIds: string[];
    depart: string | null;
    return: string | null;
    minWindKts: number | null;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // When the user navigates between spot and non-spot pages, reset the chat
  // to a mode-appropriate greeting. We key off spotId so navigating between
  // two different spots also resets (the live forecast context differs).
  const lastSpotIdRef = useRef<string | null>(spotId);
  useEffect(() => {
    if (lastSpotIdRef.current !== spotId) {
      lastSpotIdRef.current = spotId;
      setMessages([{ role: "assistant", text: getGreeting(spotId) }]);
      setIsStreaming(false);
      setLastRank(null);
      abortRef.current?.abort();
    }
  }, [spotId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // Hide on scroll-down, reveal on scroll-up (mobile only). The expanded
  // sheet stays put — losing the chat mid-message would be hostile. A small
  // jitter threshold prevents the panel from flickering on micro-scrolls.
  useEffect(() => {
    if (isExpanded) return;
    let lastY = window.scrollY;
    let ticking = false;
    const THRESHOLD = 8;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        const dy = y - lastY;
        if (Math.abs(dy) > THRESHOLD) {
          setIsHiddenByScroll(dy > 0 && y > 120);
          lastY = y;
        }
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isExpanded]);

  async function handleSend() {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: ChatMessage = { role: "user", text: trimmed };
    const history = [...messages, userMsg];
    setInput("");

    const controller = new AbortController();
    abortRef.current = controller;

    setIsStreaming(true);

    try {
      // In browse mode, try the structured ranking endpoint first. If it
      // returns real spots, render those cards; otherwise fall through to the
      // conversational AI so general questions still work.
      if (!spotId) {
        const rankRes = await fetch("/api/wind-ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: trimmed,
            priorSpotIds: lastRank?.spotIds,
            priorDepart: lastRank?.depart,
            priorReturn: lastRank?.return,
            priorMinWindKts: lastRank?.minWindKts,
          }),
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (rankRes.ok) {
          const rankData = (await rankRes.json()) as WindAskResultsData & {
            filters?: {
              depart?: string | null;
              return?: string | null;
              minWindKts?: number | null;
            };
          };

          if (rankData.results?.length) {
            setMessages([
              ...history,
              { role: "assistant", text: rankData.answer, ranking: rankData },
            ]);
            setLastRank({
              spotIds: rankData.results.map((r) => r.spotId),
              depart: rankData.filters?.depart ?? null,
              return: rankData.filters?.return ?? null,
              minWindKts: rankData.filters?.minWindKts ?? null,
            });
            return;
          }
        } else if (rankRes.status === 429 || rankRes.status === 503) {
          const body = await rankRes.json().catch(() => ({}));
          let fallback: string;
          if (rankRes.status === 429) {
            if (body.reason === "daily") {
              fallback =
                "You've hit Wind AI's daily limit (30 questions per day during the beta). Comes back tomorrow.";
            } else {
              const minutes = body.retryAfter
                ? Math.max(1, Math.ceil(body.retryAfter / 60))
                : 5;
              fallback = `Slow down a sec — too many questions in a short window. Try again in ~${minutes} min.`;
            }
          } else {
            fallback =
              "Wind AI isn't configured yet (missing API key on the server).";
          }
          setMessages([...history, { role: "assistant", text: fallback }]);
          return;
        }
      }

      setMessages([...history, { role: "assistant", text: "" }]);

      const res = await fetch("/api/wind-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // spotId is optional — when absent, the route runs in general mode.
          ...(spotId ? { spotId } : {}),
          // Skip the initial greeting — it's UI-only, not part of the dialog.
          messages: history.slice(1).map((m) => ({
            role: m.role,
            content: m.text,
          })),
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        let fallback: string;
        if (res.status === 429) {
          // Read the rate-limit detail so we can tell users *which* limit
          // they hit (burst vs daily) — a 5-min cooldown reads very
          // differently from a 24-hour one.
          const body = await res.json().catch(() => ({}));
          if (body.reason === "daily") {
            fallback =
              "You've hit Wind AI's daily limit (30 questions per day during the beta). Comes back tomorrow.";
          } else {
            const minutes = body.retryAfter
              ? Math.max(1, Math.ceil(body.retryAfter / 60))
              : 5;
            fallback = `Slow down a sec — too many questions in a short window. Try again in ~${minutes} min.`;
          }
        } else if (res.status === 503) {
          fallback =
            "Wind AI isn't configured yet (missing API key on the server).";
        } else {
          fallback = "Wind AI hit a snag. Try again?";
        }
        setMessages((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "assistant", text: fallback };
          return next;
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let acc = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        acc += decoder.decode(value, { stream: true });
        setMessages((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "assistant", text: acc };
          return next;
        });
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setMessages((prev) => {
        const next = [...prev];
        next[next.length - 1] = {
          role: "assistant",
          text: "Connection dropped before I could finish. Try again?",
        };
        return next;
      });
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  }

  const placeholder = isStreaming
    ? "Wind AI is typing..."
    : spotId
      ? "Ask about this spot..."
      : "Ask about wind, spots, kite trips...";

  return (
    <>
      {/* Collapsed state on all viewports is a floating bubble bottom-right.
          Sits above the footer / safe-area inset on mobile and clears the
          nav on desktop. Tap to expand into the chat sheet. */}
      {!isExpanded && (
        <button
          onClick={() => setIsExpanded(true)}
          aria-label="Open Wind AI"
          className={`fixed right-4 z-50 inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary text-on-primary shadow-[0_4px_20px_rgba(41,151,255,0.4)] border-2 border-white/20 backdrop-blur-md transition-all duration-300 ease-out active:scale-90
            ${isHiddenByScroll ? "translate-y-[200%] opacity-0 pointer-events-none" : "translate-y-0 opacity-100"}
          `}
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 1.25rem)" }}
        >
          <span className="text-2xl leading-none">&#10022;</span>
          <span className="absolute top-1 right-1 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-300 shadow-[0_0_8px_rgba(6,182,212,0.8)]" />
          </span>
        </button>
      )}

      {/* Backdrop when expanded */}
      {isExpanded && (
        <div
          className="fixed inset-0 bg-on-surface/40 z-40"
          onClick={() => setIsExpanded(false)}
        />
      )}

      {/* Expanded panel — full chat sheet. Bottom-anchored on mobile, fixed
          bottom-right card on desktop. */}
      {isExpanded && (
        <div
          className="fixed inset-x-0 z-50 md:inset-x-auto md:right-6 md:w-[420px]"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 1rem)" }}
        >
          <div
            className="relative mx-4 md:mx-0 rounded-2xl overflow-hidden bg-surface-dim border border-primary/30 shadow-[0_0_40px_rgba(0,113,227,0.15)] transition-all duration-300"
          >
            {/* AI Warping Plasma Background */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden z-0 mix-blend-screen opacity-80">
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[150%] h-[150%] animate-spin [animation-duration:20s]">
                <div className="absolute top-0 left-1/4 w-[50%] h-[50%] bg-primary/40 rounded-full blur-[50px]" />
                <div className="absolute bottom-1/4 right-0 w-[60%] h-[60%] bg-tertiary/30 rounded-full blur-[60px]" />
                <div className="absolute top-1/2 left-0 w-[40%] h-[40%] bg-cyan-500/30 rounded-full blur-[40px]" />
              </div>
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[120%] h-[120%] animate-spin [animation-duration:15s] [animation-direction:reverse]">
                <div className="absolute top-1/4 right-1/4 w-[40%] h-[40%] bg-blue-400/30 rounded-full blur-[40px]" />
              </div>
            </div>
            {/* Drag handle (mobile only) */}
            <div
              className="flex justify-center pt-3 pb-1 cursor-pointer md:hidden"
              onClick={() => setIsExpanded(false)}
            >
              <div className="w-10 h-1 rounded-full bg-outline-variant/40" />
            </div>

            {/* Header */}
            <div className="relative z-10 flex items-center justify-between px-5 py-4 border-b border-primary/20 bg-surface-container-low/40 backdrop-blur-xl">
              <div className="flex items-center gap-2">
                <span className="text-primary text-lg">&#10022;</span>
                <span className="text-sm font-bold text-on-surface uppercase tracking-wider">
                  Wind AI
                </span>
                <span className="relative flex h-2 w-2 ml-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.8)]" />
                </span>
                {!spotId && (
                  <span className="ml-2 text-[10px] uppercase tracking-wider text-on-surface-variant/60">
                    Browsing mode
                  </span>
                )}
              </div>
              <button
                onClick={() => setIsExpanded(false)}
                className="p-1 text-on-surface-variant/40 hover:text-on-surface transition-colors"
                aria-label="Close Wind AI"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            <div className="relative z-10 bg-surface-container-low/20 backdrop-blur-md flex flex-col">
              {/* Messages — flex-1 + min-h-0 so the input form below keeps its
                  natural height inside the overflow-hidden parent. Without this
                  the messages box pushes the form out of view on mobile. */}
              <div className="flex-1 min-h-0 px-5 py-5 space-y-4 overflow-y-auto max-h-[60vh] md:max-h-[420px]">
                {messages.map((msg, i) => {
                  const isLast = i === messages.length - 1;
                  const showTypingDot =
                    isStreaming && isLast && msg.role === "assistant" && msg.text.length === 0;
                  return (
                    <div
                      key={i}
                      className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      {msg.role === "assistant" && msg.ranking ? (
                        <div className="w-full rounded-2xl px-4 py-3 bg-surface-dim/70 text-on-surface border border-primary/20 shadow-lg">
                          <WindAskResults {...msg.ranking} />
                        </div>
                      ) : (
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed backdrop-blur-md border shadow-lg whitespace-pre-wrap ${
                            msg.role === "user"
                              ? "bg-primary/80 text-on-primary rounded-br-sm border-primary/50"
                              : "bg-surface-dim/70 text-on-surface rounded-bl-sm border-primary/20"
                          }`}
                        >
                          {msg.role === "assistant" && (
                            <span className="text-primary text-xs mr-1">&#10022;</span>
                          )}
                          {showTypingDot ? (
                            <span className="inline-flex gap-1 align-middle">
                              <span className="w-1.5 h-1.5 rounded-full bg-primary/70 animate-pulse" />
                              <span className="w-1.5 h-1.5 rounded-full bg-primary/70 animate-pulse [animation-delay:150ms]" />
                              <span className="w-1.5 h-1.5 rounded-full bg-primary/70 animate-pulse [animation-delay:300ms]" />
                            </span>
                          ) : (
                            msg.text
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              <div className="flex-none px-5 pb-5 pt-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="flex items-center gap-3 bg-surface-dim/80 backdrop-blur-xl rounded-xl p-2 border border-primary/30 shadow-[0_0_15px_rgba(0,113,227,0.1)] focus-within:border-primary focus-within:shadow-[0_0_20px_rgba(0,113,227,0.25)] transition-all"
                >
                  <input
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={placeholder}
                    disabled={isStreaming}
                    className="flex-1 bg-transparent text-sm text-on-surface placeholder:text-on-surface-variant/50 outline-none px-2 font-medium disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={!input.trim() || isStreaming}
                    className="p-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors disabled:opacity-30 disabled:cursor-default"
                  >
                    <span className="material-symbols-outlined text-xl">send</span>
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
