"use client";

import React from 'react';
import dynamic from 'next/dynamic';

const InteractiveMap = dynamic(
  () => import('./InteractiveMap'),
  { ssr: false, loading: () => <div className="w-full h-full bg-surface-dim animate-pulse" /> }
);

interface SpotMapProps {
  lat: number;
  lng: number;
  name: string;
  zoomDelta?: number;
  className?: string;
}

export function SpotMap({
  lat,
  lng,
  name,
  zoomDelta = 0.05,
  className = "",
}: SpotMapProps) {
  return (
    <div className={`relative bg-surface-dim ${className}`}>
      <InteractiveMap lat={lat} lng={lng} name={name} zoomDelta={zoomDelta} />
    </div>
  );
}
