"use client";

import { useState } from "react";
import { ALERT_CTA_COPY } from "@/lib/copy";

type State = "idle" | "saving" | "saved" | "error";

export function AlertSubscribeButton({ minStars = 4 }: { minStars?: number }) {
  const [state, setState] = useState<State>("idle");

  async function subscribe() {
    if (state === "saving" || state === "saved") return;
    setState("saving");
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minWindValueStars: minStars,
          notifyOn: "email",
        }),
      });
      setState(res.ok ? "saved" : "error");
    } catch {
      setState("error");
    }
  }

  const label =
    state === "saved"
      ? "Alert created"
      : state === "saving"
        ? "Saving…"
        : state === "error"
          ? "Try again"
          : ALERT_CTA_COPY;

  return (
    <button
      onClick={subscribe}
      disabled={state === "saving" || state === "saved"}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg text-[11px] font-bold tracking-widest uppercase transition-all ${
        state === "saved"
          ? "bg-primary/10 text-primary border border-primary/30"
          : "border border-outline-variant/30 bg-surface-container-highest/20 text-on-surface-variant hover:bg-surface-container-highest/40"
      }`}
    >
      <span className="material-symbols-outlined text-sm">
        {state === "saved" ? "notifications_active" : "notifications"}
      </span>
      {label}
    </button>
  );
}
