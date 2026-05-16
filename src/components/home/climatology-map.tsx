"use client";

// Thin wrapper that dynamically imports the Leaflet-based map so it never
// runs on the server (Leaflet touches `window` at module-eval time).

import dynamic from "next/dynamic";
import { KiteSpot, WindSpeedUnit } from "@/types";

const ClimatologyMapInner = dynamic(
  () => import("./ClimatologyMapInner"),
  {
    ssr: false,
    loading: () => (
      <div className="h-full w-full flex items-center justify-center text-sm text-on-surface-variant">
        Loading map…
      </div>
    ),
  },
);

export function ClimatologyMap(props: {
  spots: KiteSpot[];
  month: number;
  windUnit: WindSpeedUnit;
}) {
  return <ClimatologyMapInner {...props} />;
}
