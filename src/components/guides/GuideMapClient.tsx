"use client";

import dynamic from "next/dynamic";

export interface GuideMapPoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

// Leaflet touches `window`, so it only loads in the browser.
const GuideMapInner = dynamic(() => import("./GuideMapInner"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-surface-container" />,
});

export function GuideMapClient({ points }: { points: GuideMapPoint[] }) {
  return <GuideMapInner points={points} />;
}
