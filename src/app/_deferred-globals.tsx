"use client";

import dynamic from "next/dynamic";

const SpotlightCursor = dynamic(
  () => import("@/components/ui/spotlight-cursor").then((m) => m.SpotlightCursor),
  { ssr: false, loading: () => null },
);
const WindTipPanel = dynamic(
  () => import("@/components/spots/wind-tip-panel").then((m) => m.WindTipPanel),
  { ssr: false, loading: () => null },
);

export function DeferredSpotlightCursor() {
  return <SpotlightCursor />;
}

export function DeferredWindTipPanel() {
  return <WindTipPanel />;
}
