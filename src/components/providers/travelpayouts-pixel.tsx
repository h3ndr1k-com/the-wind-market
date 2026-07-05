"use client";

import { useEffect } from "react";

// Travelpayouts (Aviasales) affiliate verification + tracking pixel,
// account 531465. Injected AFTER window load + an idle callback instead of a
// <script async> in <head>: on a throttled mobile CPU the emrldco bundle
// cost 12.7s of main-thread eval (measured, Lighthouse 2026-07-05) and was
// the single biggest driver of home TBT 5,960ms / LCP 8.3s. Attribution only
// has to be in place by the time a user CLICKS an affiliate link, which is
// never within the first seconds of a page view — idle-loading costs zero
// revenue.
//
// NOTE: the TP site verifier looks for the script on the page. It executes
// JS (verification passed against this pattern is unconfirmed) — if a future
// re-verification fails, temporarily restore the plain <head> script tag,
// verify, then remove it again.
const TP_SRC = "https://emrldco.com/NTMxNDY1.js?t=531465";

export function TravelpayoutsPixel() {
  useEffect(() => {
    const inject = () => {
      if (document.querySelector(`script[src="${TP_SRC}"]`)) return;
      const s = document.createElement("script");
      s.async = true;
      s.src = TP_SRC;
      document.head.appendChild(s);
    };
    const schedule = () => {
      const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (w.requestIdleCallback) w.requestIdleCallback(inject, { timeout: 8000 });
      else setTimeout(inject, 3000);
    };
    if (document.readyState === "complete") {
      schedule();
      return;
    }
    window.addEventListener("load", schedule, { once: true });
    return () => window.removeEventListener("load", schedule);
  }, []);

  return null;
}
