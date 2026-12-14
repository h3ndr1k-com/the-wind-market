"use client";

import { MapContainer, TileLayer, Marker, Popup, ZoomControl } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { getMapBasemap } from "@/lib/map-tiles";
import type { GuideMapPoint } from "./GuideMapClient";

// Same marker-icon fix as InteractiveMap: Leaflet guesses icon paths
// relative to the page unless _getIconUrl is removed.
delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "",
  shadowSize: [0, 0],
});

export default function GuideMapInner({ points }: { points: GuideMapPoint[] }) {
  const basemap = getMapBasemap("spot");
  const single = points.length === 1;
  const view = single
    ? { center: [points[0].lat, points[0].lon] as [number, number], zoom: 11 }
    : { bounds: L.latLngBounds(points.map((p) => [p.lat, p.lon] as [number, number])).pad(0.25) };
  return (
    <MapContainer
      className={basemap.containerClass}
      {...view}
      style={{ height: "100%", width: "100%", zIndex: 0 }}
      scrollWheelZoom={false}
      zoomControl={false}
      attributionControl
    >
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
      {points.map((p) => (
        <Marker key={p.id} position={[p.lat, p.lon]} title={p.name}>
          <Popup>
            <a href={`/spots/${p.id}`}>{p.name}: wind and flights</a>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
