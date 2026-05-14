"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  from: string;
}

export function GateClient({ from }: Props) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !password) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/gate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        // Hard navigation so middleware re-runs and reads the new cookie.
        window.location.assign(from);
        return;
      }
      if (res.status === 401) {
        setError("Wrong password.");
      } else {
        setError("Something went wrong. Try again.");
      }
    } catch {
      setError("Network error. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-gradient-to-b from-[#0a1224] via-[#0e1a35] to-[#0a1224] px-6 text-center overflow-y-auto">
      {/* Wind streak accents — same motif as the original splash. */}
      <div className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-gradient-to-r from-transparent via-tertiary/40 to-transparent" />

      <div className="relative max-w-2xl w-full space-y-6 py-12">
        <span className="material-symbols-outlined text-6xl md:text-7xl text-primary">
          kitesurfing
        </span>

        <p className="text-xs uppercase tracking-[0.3em] text-primary font-bold">
          The Wind Market · Private beta
        </p>

        <h1 className="text-5xl md:text-7xl font-headline font-bold tracking-tighter text-on-surface leading-[0.95]">
          Something <span className="italic text-primary">amazing</span> is being built here.
        </h1>

        <p className="text-base md:text-lg text-on-surface-variant max-w-xl mx-auto leading-relaxed">
          A wind-first travel planner for kite, wing, and windsurf riders.
          Find the best wind for your money — then book the flight in one flow.
        </p>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col sm:flex-row gap-3 justify-center items-stretch pt-4 max-w-md mx-auto"
        >
          <input
            type="password"
            placeholder="Invite password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            autoFocus
            autoComplete="current-password"
            aria-label="Invite password"
            className="flex-1 bg-surface-container-high text-on-surface rounded-xl px-5 py-4 border-2 border-white/20 focus:border-primary outline-none text-sm placeholder:text-on-surface-variant/60 transition-colors"
          />
          <button
            type="submit"
            disabled={submitting || !password}
            className="bg-gradient-to-r from-primary to-primary-container text-on-primary font-bold px-8 py-4 rounded-xl hover:opacity-90 transition-all text-sm uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
                Checking
              </>
            ) : (
              <>
                Enter
                <span className="material-symbols-outlined text-base">arrow_forward</span>
              </>
            )}
          </button>
        </form>

        {error && (
          <p className="text-error text-sm font-bold" role="alert">
            {error}
          </p>
        )}

        <a
          href="mailto:Hdky@pm.me?subject=Notify%20me%20when%20The%20Wind%20Market%20launches"
          className="inline-block text-on-surface-variant hover:text-primary text-xs uppercase tracking-widest font-bold transition-colors pt-2"
        >
          Get notified at launch →
        </a>
      </div>

      <p className="absolute bottom-6 text-[10px] uppercase tracking-widest text-on-surface-variant/50">
        Beta in progress
      </p>
    </div>
  );
}
