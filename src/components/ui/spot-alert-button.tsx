"use client";

import { useState } from "react";
import { useProfile } from "@/hooks/useProfile";
import type { CreateUserAlertInput } from "@/types";

interface SpotAlertButtonProps {
  spotId: string;
  origin: string;        // IATA, e.g. "YUL"
  destination: string;   // IATA, e.g. "CUN"
  departEarliest: string; // YYYY-MM-DD
  departLatest: string;  // YYYY-MM-DD
  defaultPriceUsd?: number | null; // live price to pre-fill as a floor
  size?: "sm" | "md";
}

type State = "idle" | "form" | "saving" | "saved" | "error" | "needs-email";

/**
 * Per-spot alert button. Captures price ceiling and/or wind-value threshold,
 * POSTs to /api/alerts, shows success. Email comes from the user's profile
 * (stored in localStorage via useProfile). If the user hasn't set an email,
 * we redirect them to /profile instead of silently failing.
 */
export function SpotAlertButton({
  spotId,
  origin,
  destination,
  departEarliest,
  departLatest,
  defaultPriceUsd,
  size = "sm",
}: SpotAlertButtonProps) {
  const { profile, mounted } = useProfile();
  const [state, setState] = useState<State>("idle");

  // Form inputs. Pre-fill price with the live price so the user can just
  // shift the decimal — easier than typing from scratch.
  const [priceInput, setPriceInput] = useState<string>(
    defaultPriceUsd ? String(Math.floor(defaultPriceUsd)) : ""
  );
  const [windStarsInput, setWindStarsInput] = useState<string>("");

  async function submit() {
    if (!profile?.email) {
      setState("needs-email");
      return;
    }
    const priceThresholdUsd = priceInput ? Number(priceInput) : null;
    const minWindValueStars = windStarsInput ? Number(windStarsInput) : null;

    if (priceThresholdUsd == null && minWindValueStars == null) {
      setState("error");
      return;
    }

    const payload: CreateUserAlertInput = {
      email: profile.email,
      spotId,
      origin,
      destination,
      departEarliest,
      departLatest,
      priceThresholdUsd,
      minWindValueStars,
    };

    setState("saving");
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        // Stash the per-email token so the /alerts page can list & delete
        // this email's alerts without exposing them to anyone (IDOR fix).
        const json = (await res.json().catch(() => null)) as { token?: string } | null;
        if (json?.token) {
          localStorage.setItem(`alertToken:${profile.email.trim().toLowerCase()}`, json.token);
        }
        setState("saved");
      } else {
        setState("error");
      }
    } catch {
      setState("error");
    }
  }

  if (!mounted) return null;

  // min-h-[44px] enforces a WCAG-compliant tap target on mobile even though
  // the visual height stays close to the original (text-[11px] is tiny). The
  // inline-flex+items-center centers the label vertically inside the bigger
  // hit area, so the button looks unchanged but is actually tappable.
  const pad = size === "sm" ? "px-3 py-2 min-h-[40px]" : "px-4 py-2.5 min-h-[44px]";
  const fontSize = size === "sm" ? "text-[11px]" : "text-xs";

  // Expanded form state: show inline controls for threshold input.
  if (state === "form") {
    return (
      <div
        className="flex flex-col gap-2 p-3 rounded-lg bg-surface-container border border-outline-variant/30 min-w-[240px]"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          Alert me when…
        </span>
        <label className="flex items-center gap-2 text-xs">
          <span className="text-on-surface-variant min-w-[80px]">Price ≤</span>
          <input
            type="number"
            inputMode="numeric"
            placeholder="USD"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 bg-surface-container-highest rounded px-2 py-1 text-sm outline-none focus:ring-2 ring-primary"
          />
        </label>
        <label className="flex items-center gap-2 text-xs">
          <span className="text-on-surface-variant min-w-[80px]">Wind ≥</span>
          <input
            type="number"
            step="0.5"
            min="1"
            max="5"
            placeholder="stars (1–5)"
            value={windStarsInput}
            onChange={(e) => setWindStarsInput(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 bg-surface-container-highest rounded px-2 py-1 text-sm outline-none focus:ring-2 ring-primary"
          />
        </label>
        <span className="text-[10px] text-outline">
          Email: {profile.email || "none — set in Profile first"}
        </span>
        <div className="flex gap-2 mt-1">
          <button
            onClick={submit}
            disabled={!priceInput && !windStarsInput}
            className="flex-1 inline-flex items-center justify-center px-3 py-2 min-h-[44px] rounded bg-primary text-on-primary text-[11px] font-bold uppercase tracking-widest disabled:opacity-40"
          >
            Save alert
          </button>
          <button
            onClick={() => setState("idle")}
            className="inline-flex items-center justify-center px-3 py-2 min-h-[44px] rounded text-[11px] text-on-surface-variant hover:text-on-surface"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (state === "saved") {
    return (
      <span
        className={`inline-flex items-center gap-1.5 ${pad} rounded-lg ${fontSize} font-bold tracking-widest uppercase bg-primary/10 text-primary border border-primary/30`}
      >
        <span className="material-symbols-outlined text-sm">notifications_active</span>
        Alert saved
      </span>
    );
  }

  if (state === "needs-email") {
    return (
      <a
        href="/profile"
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex items-center gap-1.5 ${pad} rounded-lg ${fontSize} font-bold tracking-widest uppercase border border-primary/30 text-primary hover:bg-primary/10`}
      >
        <span className="material-symbols-outlined text-sm">mail</span>
        Set email in Profile
      </a>
    );
  }

  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setState(profile?.email ? "form" : "needs-email");
      }}
      className={`inline-flex items-center gap-1.5 ${pad} rounded-lg ${fontSize} font-bold tracking-widest uppercase border-2 border-white/20 text-on-surface-variant hover:text-primary hover:border-primary/60 transition-colors`}
    >
      <span className="material-symbols-outlined text-sm">
        {state === "error" ? "error" : "notifications"}
      </span>
      {state === "error" ? "Try again" : "Alert me"}
    </button>
  );
}
