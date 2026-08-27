"use client";

import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, ZoomControl, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { getMapBasemap } from '@/lib/map-tiles';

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
  const basemap = getMapBasemap("spot");

  return (
    <MapContainer
      className={basemap.containerClass}
      center={[lat, lng]}
      zoom={zoomLevel}
      style={{ height: '100%', width: '100%', zIndex: 0 }}
      zoomControl={false}
      attributionControl={true}
      fadeAnimation={false}
      zoomAnimation={true}
    >
      <ResizeFix />
      {basemap.layers.map((layer) => (
        <TileLayer
          key={layer.url}
          url={layer.url}
          subdomains={layer.subdomains}
          attribution={layer.attribution}
          keepBuffer={layer.keepBuffer}
          className={layer.className}
        />
      ))}
      <ZoomControl position="topright" />
      <Marker position={[lat, lng]} title={name} />
    </MapContainer>
  );
}
