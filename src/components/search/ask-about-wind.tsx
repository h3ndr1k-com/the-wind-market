"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { StarRating } from "@/components/ui/star-rating";

interface AskResultCard {
  spotId: string;
  name: string;
  country: string;
  href: string;
  avgWindKts: number;
  peakWindKts: number;
  kiteableDaysPct: number;
  kiteableDays: number;
  totalDays: number;
  windValueStars: number;
  dominantDirection: string | null;
  conditions: string[];
  skillLevels: string[];
}

interface AskTurn {
  role: "user" | "assistant";
  text: string;
  results?: AskResultCard[];
  assumptions?: string[];
  forecastLabel?: string | null;
  dealsHref?: string | null;
  clarify?: boolean;
}

interface AskAboutWindProps {
  origin?: string;
}

const EXAMPLES = [
  "Where looks windy in the Caribbean next week?",
  "Show me spots with at least 18 knots.",
  "Which of these spots has the best kite conditions?",
];

export function AskAboutWind({ origin = "" }: AskAboutWindProps) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [priorSpotIds, setPriorSpotIds] = useState<string[]>([]);
  const [priorDepart, setPriorDepart] = useState<string | null>(null);
  const [priorReturn, setPriorReturn] = useState<string | null>(null);
  const [priorMinWindKts, setPriorMinWindKts] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, open, loading]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function freshSearch() {
    setTurns([]);
    setPriorSpotIds([]);
    setPriorDepart(null);
    setPriorReturn(null);
    setPriorMinWindKts(null);
    setError(null);
    setInput("");
    inputRef.current?.focus();
  }

  async function submit(question?: string) {
    const trimmed = (question ?? input).trim();
    if (!trimmed || loading) return;

    setOpen(true);
    setError(null);
    setInput("");
    setTurns((prev) => [...prev, { role: "user", text: trimmed }]);
    setLoading(true);

    try {
      const res = await fetch("/api/wind-ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          priorSpotIds,
          priorDepart,
          priorReturn,
          priorMinWindKts,
          ...(origin ? { origin } : {}),
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          message?: string;
          error?: string;
          reason?: string;
          retryAfter?: number;
        };
        if (res.status === 429) {
          const minutes = body.retryAfter
            ? Math.max(1, Math.ceil(body.retryAfter / 60))
            : 5;
          setError(
            body.reason === "daily"
              ? "Daily AI limit reached — try again tomorrow, or use Find Deals above."
              : `Too many questions — try again in ~${minutes} min, or use Find Deals.`,
          );
        } else if (res.status === 503) {
          setError(
            "Ask about wind is temporarily unavailable. Use Find Deals for the same forecasts.",
          );
        } else {
          setError(
            body.message ||
              "Couldn’t answer that. Use Find Deals above for structured search.",
          );
        }
        return;
      }

      const data = (await res.json()) as {
        answer: string;
        assumptions?: string[];
        clarifyQuestion?: string | null;
        results?: AskResultCard[];
        dealsHref?: string | null;
        filters?: {
          minWindKts?: number;
          depart?: string | null;
          return?: string | null;
        };
        forecast?: {
          source: string;
          cacheAgeMin: number | null;
          coveragePct: number;
          window: { depart: string; return: string } | null;
        };
      };

      const results = data.results ?? [];
      if (results.length > 0) {
        setPriorSpotIds(results.map((r) => r.spotId));
      }
      // Keep the last successful window so “which of these?” re-ranks the same
      // conditions instead of silently switching to a new default week.
      if (data.filters?.depart && data.filters?.return) {
        setPriorDepart(data.filters.depart);
        setPriorReturn(data.filters.return);
      }
      if (data.filters?.minWindKts != null) {
        setPriorMinWindKts(data.filters.minWindKts);
      }

      const age = data.forecast?.cacheAgeMin;
      const forecastLabel =
        data.forecast?.source === "open-meteo-cache"
          ? `Forecast ${
              age == null ? "from cache" : age <= 1 ? "just refreshed" : `${age} min old`
            } · ${data.forecast.coveragePct}% spot coverage`
          : data.forecast?.coveragePct === 0
            ? "Live forecast coverage unavailable"
            : null;

      setTurns((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.answer,
          results,
          assumptions: data.assumptions,
          forecastLabel,
          dealsHref: data.dealsHref,
          clarify: Boolean(data.clarifyQuestion) && results.length === 0,
        },
      ]);
    } catch {
      setError(
        "Connection dropped. Check your network, or use Find Deals above.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full mt-3" data-ask-about-wind="">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group flex w-full items-center gap-3 rounded-xl border border-white/25 bg-[#0c162a]/80 px-4 py-3 text-left transition-colors hover:border-tertiary/50 hover:bg-[#0c162a]"
          aria-expanded={false}
          aria-controls={inputId}
        >
          <span className="material-symbols-outlined text-tertiary text-xl" aria-hidden>
            chat_bubble
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[10px] uppercase font-bold tracking-wider text-tertiary">
              Ask about wind
            </span>
            <span className="block text-sm text-on-surface/80 truncate group-hover:text-on-surface">
              e.g. Where looks windy in the Caribbean next week?
            </span>
          </span>
          <span className="material-symbols-outlined text-on-surface-variant text-lg" aria-hidden>
            arrow_forward
          </span>
        </button>
      ) : (
        <section
          className="rounded-2xl border border-white/30 bg-[#0c162a] overflow-hidden"
          aria-label="Ask about wind"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-white/20">
            <div className="flex items-center gap-2 min-w-0">
              <span className="material-symbols-outlined text-tertiary text-lg" aria-hidden>
                chat_bubble
              </span>
              <h2 className="text-xs uppercase font-bold tracking-wider text-tertiary truncate">
                Ask about wind
              </h2>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={freshSearch}
                className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-on-surface/70 hover:text-on-surface rounded-md hover:bg-white/5"
              >
                Fresh search
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-md text-on-surface-variant hover:text-on-surface hover:bg-white/5"
                aria-label="Collapse Ask about wind"
              >
                <span className="material-symbols-outlined text-lg" aria-hidden>
                  expand_less
                </span>
              </button>
            </div>
          </div>

          <div
            ref={listRef}
            className="max-h-[min(52vh,420px)] overflow-y-auto px-4 py-3 space-y-3"
            aria-live="polite"
          >
            {turns.length === 0 && !loading && (
              <div className="space-y-2">
                <p className="text-sm text-on-surface/75">
                  Ask in plain language. Answers use the same spot catalog and
                  forecast cache as Find Deals — no invented wind speeds.
                </p>
                <ul className="flex flex-col gap-1.5">
                  {EXAMPLES.map((ex) => (
                    <li key={ex}>
                      <button
                        type="button"
                        onClick={() => void submit(ex)}
                        className="w-full text-left text-sm text-primary hover:text-primary/90 underline-offset-2 hover:underline"
                      >
                        {ex}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {turns.map((t, i) => (
              <div
                key={`${t.role}-${i}`}
                className={
                  t.role === "user"
                    ? "ml-6 rounded-xl bg-primary/15 border border-primary/25 px-3 py-2 text-sm text-on-surface"
                    : "mr-2 space-y-2"
                }
              >
                {t.role === "user" ? (
                  <p className="whitespace-pre-wrap">{t.text}</p>
                ) : (
                  <>
                    <p className="text-sm text-on-surface whitespace-pre-wrap leading-relaxed">
                      {t.text}
                    </p>
                    {t.assumptions && t.assumptions.length > 0 && (
                      <p className="text-[11px] text-on-surface-variant">
                        Assumption: {t.assumptions.join(" · ")}
                      </p>
                    )}
                    {t.forecastLabel && (
                      <p className="text-[11px] text-on-surface-variant">{t.forecastLabel}</p>
                    )}
                    {t.results && t.results.length > 0 && (
                      <ul className="grid gap-2 sm:grid-cols-2">
                        {t.results.map((r, idx) => (
                          <li key={r.spotId}>
                            <Link
                              href={r.href}
                              prefetch={false}
                              className="block rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2.5 transition-colors"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
                                    #{idx + 1} · {r.country}
                                  </div>
                                  <div className="font-headline font-bold text-on-surface truncate">
                                    {r.name}
                                  </div>
                                </div>
                                <StarRating score={r.windValueStars} size="sm" showNumeric />
                              </div>
                              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-on-surface-variant">
                                <span>
                                  <span className="font-bold text-on-surface">
                                    {Math.round(r.avgWindKts)}
                                  </span>{" "}
                                  kts avg
                                </span>
                                <span>
                                  <span className="font-bold text-on-surface">
                                    {Math.round(r.kiteableDaysPct)}%
                                  </span>{" "}
                                  rideable
                                </span>
                                {r.dominantDirection && (
                                  <span>Dir {r.dominantDirection}</span>
                                )}
                              </div>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    {t.dealsHref && (
                      <p className="text-xs">
                        <Link
                          href={t.dealsHref}
                          className="text-primary font-semibold hover:underline underline-offset-2"
                        >
                          Open matching Find Deals search
                        </Link>
                      </p>
                    )}
                  </>
                )}
              </div>
            ))}

            {loading && (
              <div
                className="flex items-center gap-2 text-sm text-on-surface-variant"
                role="status"
                aria-busy="true"
              >
                <span className="inline-flex gap-1" aria-hidden>
                  <span className="w-1.5 h-1.5 rounded-full bg-tertiary animate-pulse" />
                  <span className="w-1.5 h-1.5 rounded-full bg-tertiary animate-pulse [animation-delay:120ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-tertiary animate-pulse [animation-delay:240ms]" />
                </span>
                Ranking spots from the forecast cache…
              </div>
            )}

            {error && (
              <p className="text-sm text-error" role="alert">
                {error}
              </p>
            )}
          </div>

          <form
            className="flex items-center gap-2 border-t border-white/20 px-3 py-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              Follow-up wind question
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              placeholder={
                turns.length === 0
                  ? "Ask about wind, regions, or knot floors…"
                  : "Refine or ask a follow-up…"
              }
              className="flex-1 min-w-0 bg-transparent text-sm text-on-surface placeholder:text-on-surface/45 outline-none disabled:opacity-60"
              maxLength={4000}
              autoComplete="off"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="shrink-0 rounded-lg bg-primary px-3 py-2 text-on-primary disabled:opacity-40 hover:bg-primary/90"
              aria-label="Send question"
            >
              <span className="material-symbols-outlined text-lg" aria-hidden>
                send
              </span>
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
