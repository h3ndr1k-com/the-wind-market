"use client";

import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, ZoomControl } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Fix leaflet icon issue in Next.js
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

interface InteractiveMapProps {
  lat: number;
  lng: number;
  name: string;
  zoomDelta?: number;
}

export default function InteractiveMap({ lat, lng, name, zoomDelta = 0.015 }: InteractiveMapProps) {
  // Convert zoomDelta roughly to a Leaflet zoom level. 
  // 0.015 is quite close, maybe zoom level 12 or 13.
  const zoomLevel = zoomDelta < 0.02 ? 12 : 10;

  return (
    <MapContainer 
      center={[lat, lng]} 
      zoom={zoomLevel} 
      style={{ height: '100%', width: '100%', zIndex: 0 }}
      zoomControl={false} // Disable default zoom so we can add it cleanly if needed
      attributionControl={false} // Hide the clunky text
    >
      {/* We use CartoDB Positron (light_all) for a beautiful, clean, muted basemap */}
      <TileLayer
        url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
      />
      <ZoomControl position="bottomright" />
      <Marker position={[lat, lng]} />
    </MapContainer>
  );
}
