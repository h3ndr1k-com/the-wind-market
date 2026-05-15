"use client";

import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, ZoomControl, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Fix leaflet icon issue in Next.js — Leaflet's prototype carries a private
// _getIconUrl that resolves icon paths relative to the page; deleting it
// forces our explicit URLs below to win. The cast targets just that field.
delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: '',
  shadowSize: [0, 0],
});

function ResizeFix() {
  const map = useMap();
  useEffect(() => {
    // Invalidate size after a short delay to ensure the container is fully rendered
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 250);
    return () => clearTimeout(timer);
  }, [map]);
  return null;
}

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
      zoomControl={false}
      attributionControl={true}
      fadeAnimation={false}
      zoomAnimation={true}
    >
      <ResizeFix />
      {/* CartoDB Dark Matter via CARTO's CDN — grayscale dark basemap that
          matches the app's dark theme (white labels on charcoal land, black
          water). Free, no API key required; previously used Stadia Maps but
          their service requires an API key for non-localhost domains and was
          rejecting prod requests with "invalid authentication". CARTO serves
          the same OSM-derived dataset under a no-key terms-of-service.
          keepBuffer=4 holds extra off-screen tile rings so panning + zoom
          reveal fewer blank squares while new tiles fetch. */}
      <TileLayer
        url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        subdomains={['a', 'b', 'c', 'd']}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
        keepBuffer={4}
      />
      <ZoomControl position="topright" />
      <Marker position={[lat, lng]} title={name} />
    </MapContainer>
  );
}
