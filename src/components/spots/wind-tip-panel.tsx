"use client";

import { useState, useRef, useEffect } from "react";
import { KiteSpot } from "@/types";

interface WindTipPanelProps {
  spot: KiteSpot;
  hourly: unknown[];
}

interface ChatMessage {
  role: "assistant" | "user";
  text: string;
}

function getGreeting(spot: KiteSpot): string {
  return `Hey! I'm your Wind AI for ${spot.name}. Ask me anything — best time to go, what kite size to bring, local tips, you name it.`;
}

export function WindTipPanel({ spot }: WindTipPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isHiddenByScroll, setIsHiddenByScroll] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    { role: "assistant", text: getGreeting(spot) },
  ]);
  const [isStreaming, setIsStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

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

    setMessages([...history, { role: "assistant", text: "" }]);
    setInput("");
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/wind-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spotId: spot.id,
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
            fallback = "You've hit Wind AI's daily limit (30 questions per day during the beta). Comes back tomorrow.";
          } else {
            const minutes = body.retryAfter ? Math.max(1, Math.ceil(body.retryAfter / 60)) : 5;
            fallback = `Slow down a sec — too many questions in a short window. Try again in ~${minutes} min.`;
          }
        } else if (res.status === 503) {
          fallback = "Wind AI isn't configured yet (missing API key on the server).";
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

  return (
    <>
      {/* Mobile: collapsed state is a small floating AI button. Sits above
          the bottom nav (uses env(safe-area-inset-bottom) so it never gets
          covered by the iPhone home indicator). Tap to expand into the
          full chat sheet — same expanded layout as desktop. */}
      {!isExpanded && (
        <button
          onClick={() => setIsExpanded(true)}
          aria-label={`Ask Wind AI about ${spot.name}`}
          className={`md:hidden fixed right-4 z-50 inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary text-on-primary shadow-[0_4px_20px_rgba(41,151,255,0.4)] border-2 border-white/20 backdrop-blur-md transition-all duration-300 ease-out active:scale-90
            ${isHiddenByScroll ? "translate-y-[200%] opacity-0 pointer-events-none" : "translate-y-0 opacity-100"}
          `}
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 5.5rem)" }}
        >
          <span className="text-2xl leading-none">&#10022;</span>
          <span className="absolute top-1 right-1 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-300 shadow-[0_0_8px_rgba(6,182,212,0.8)]" />
          </span>
        </button>
      )}

      {/* Backdrop when expanded on mobile */}
      {isExpanded && (
        <div
          className="fixed inset-0 bg-on-surface/40 z-40 md:hidden"
          onClick={() => setIsExpanded(false)}
        />
      )}

      {/* Panel — full chat sheet. Mobile: only renders when expanded.
          Desktop: always inline at md:relative. */}
      <div
        className={`
          z-50 transition-all duration-300 ease-out
          md:relative md:mt-8 md:mb-0 md:left-auto md:right-auto md:translate-y-0 md:opacity-100 md:pointer-events-auto md:block
          ${isExpanded
            ? "fixed inset-x-0"
            : "hidden md:block md:bottom-auto"}
        `}
        style={isExpanded ? { bottom: "calc(env(safe-area-inset-bottom) + 4.5rem)" } : undefined}
      >
        <div
          className={`
            relative mx-4 md:mx-0 rounded-2xl overflow-hidden
            bg-surface-dim border border-primary/30
            shadow-[0_0_40px_rgba(0,113,227,0.15)]
            md:rounded-2xl
            transition-all duration-300
          `}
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
            onClick={() => setIsExpanded(!isExpanded)}
          >
            <div className="w-10 h-1 rounded-full bg-outline-variant/40" />
          </div>

          {/* Header */}
          <div className="relative z-10 flex items-center justify-between px-5 py-4 border-b border-primary/20 bg-surface-container-low/40 backdrop-blur-xl">
            <div
              className="flex items-center gap-2 cursor-pointer md:cursor-default"
              onClick={() => !isExpanded && setIsExpanded(true)}
            >
              <span className="text-primary text-lg">&#10022;</span>
              <span className="text-sm font-bold text-on-surface uppercase tracking-wider">
                Wind AI
              </span>
                <span className="relative flex h-2 w-2 ml-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.8)]" />
                </span>
              </div>
            <button
              onClick={() => setIsExpanded(false)}
              className="p-1 text-on-surface-variant/40 hover:text-on-surface transition-colors md:hidden"
              aria-label="Close Wind AI"
            >
              <span className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>


          <div
            className={`
              relative z-10 overflow-hidden transition-all duration-300 ease-out bg-surface-container-low/20 backdrop-blur-md flex flex-col
              ${isExpanded ? "max-h-[60vh] opacity-100" : "max-h-0 opacity-0 md:max-h-[400px] md:opacity-100"}
            `}
          >
            {/* Messages — flex-1 + min-h-0 so the input form below keeps its
                natural height inside the overflow-hidden parent. Without this
                the messages box pushes the form out of view on mobile. */}
            <div className="flex-1 min-h-0 px-5 py-5 space-y-4 overflow-y-auto md:max-h-[320px]">
              {messages.map((msg, i) => {
                const isLast = i === messages.length - 1;
                const showTypingDot =
                  isStreaming && isLast && msg.role === "assistant" && msg.text.length === 0;
                return (
                  <div
                    key={i}
                    className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                  >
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
                  placeholder={isStreaming ? "Wind AI is typing..." : `Ask about ${spot.name}...`}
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
    </>
  );
}
