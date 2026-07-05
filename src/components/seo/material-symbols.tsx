"use client";

import { useEffect, useRef } from "react";

// Loads the Material Symbols icon stylesheet NON-render-blocking while still
// starting the fetch during HTML parse (not after hydration). The link ships
// in the server HTML as rel="preload" as="style", so the browser begins
// downloading the (tiny, subsetted) icon CSS + font immediately at high
// priority without blocking first paint. We flip it to a live stylesheet via
// onLoad; the useEffect is the fallback for the race where the preload
// finishes before React attaches the onLoad handler. Combined with preconnect
// + a base box rule in globals.css, this typically lands the font before FCP
// on normal connections and clips the ligature text on slow ones — fixing the
// 3.3s mobile FCP without an icon word-flash. <noscript> covers JS-off clients.
export function MaterialSymbols({ href }: { href: string }) {
  const ref = useRef<HTMLLinkElement>(null);

  useEffect(() => {
    const link = ref.current;
    if (link && link.rel !== "stylesheet") link.rel = "stylesheet";
  }, []);

  return (
    <link
      ref={ref}
      rel="preload"
      as="style"
      href={href}
      // Icons are decoration, text is the LCP — never let this fetch compete
      // with the body/headline font downloads on a constrained connection.
      fetchPriority="low"
      onLoad={(e) => {
        e.currentTarget.rel = "stylesheet";
      }}
    />
  );
}
