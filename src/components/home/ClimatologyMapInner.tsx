"use client";

import { useEffect, useMemo } from "react";
import { MapContainer, TileLayer, useMap, Marker, Popup } from "react-leaflet";
import L from "leaflet";
import Link from "next/link";
import "leaflet/dist/leaflet.css";
import { KiteSpot, WindSpeedUnit } from "@/types";
import { formatWindSpeed } from "@/lib/units";

// Match InteractiveMap.tsx's icon shim so we don't show a broken default
// marker in production. We don't actually use the default marker (we use
// divIcons below) but Leaflet still tries to resolve the icon URL on first
// load and emits a 404 if this is missing.
delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "",
  shadowSize: [0, 0],
});

interface ClimatologyMapInnerProps {
  spots: KiteSpot[];
  month: number;
  windUnit: WindSpeedUnit;
}

// Pick a marker color from a kite-friendly wind ramp.
// Below 12 kt → grey (not kiteable). 12-15 → cyan (light). 15-22 → primary
// (sweet spot). 22+ → tertiary/orange (strong, advanced).
function windTone(kts: number): { bg: string; ring: string } {
  if (kts < 12) return { bg: "#6b7280", ring: "rgba(107,114,128,0.4)" };
  if (kts < 15) return { bg: "#06b6d4", ring: "rgba(6,182,212,0.45)" };
  if (kts < 22) return { bg: "#a855f7", ring: "rgba(168,85,247,0.45)" };
  return { bg: "#f97316", ring: "rgba(249,115,22,0.45)" };
}

// Tiny resize-fix — Leaflet sometimes renders into a zero-height container
// during route transitions and stays blank until window resizes. Force a
// recompute on mount.
function ResizeFix() {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 200);
    return () => clearTimeout(t);
  }, [map]);
  return null;
}

// Fit bounds to all visible spots once on mount + whenever the spot set
// changes. The user's pan/zoom is preserved during the same session — we
// only fit on the spot list changing identity.
function FitToSpots({ spots }: { spots: KiteSpot[] }) {
  const map = useMap();
  useEffect(() => {
    if (spots.length === 0) return;
    const bounds = L.latLngBounds(spots.map((s) => [s.lat, s.lon] as [number, number]));
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 6 });
  }, [map, spots]);
  return null;
}

export default function ClimatologyMapInner({
  spots,
  month,
  windUnit,
}: ClimatologyMapInnerProps) {
  // Pre-build divIcons so we don't recreate them per render frame.
  const markers = useMemo(
    () =>
      spots.map((s) => {
        const kt = s.meanWindKtsByMonth?.[month - 1] ?? 0;
        const tone = windTone(kt);
        const icon = L.divIcon({
          className: "",
          html: `<div style="
            width:34px;height:34px;border-radius:9999px;
            background:${tone.bg};box-shadow:0 0 0 6px ${tone.ring};
            display:flex;align-items:center;justify-content:center;
            color:white;font-weight:700;font-size:10px;font-family:system-ui;
            border:2px solid rgba(255,255,255,0.85);
          ">${Math.round(kt)}</div>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        });
        return { spot: s, icon, kt };
      }),
    [spots, month],
  );

  return (
    <MapContainer
      center={[20, 0]}
      zoom={2}
      style={{ height: "100%", width: "100%", zIndex: 0 }}
      zoomControl={true}
      worldCopyJump
      attributionControl={true}
    >
      <ResizeFix />
      <FitToSpots spots={spots} />
      {/* Two-layer setup: base geography (no labels) + labels overlay we can
          style independently. The default CARTO dark_all label tone is too
          muted on grayscale land; brightening just the labels layer via the
          .climatology-map-labels CSS class (defined in globals.css) pushes
          country names + borders toward white without blowing out the rest
          of the map. */}
      <TileLayer
        url="https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png"
        subdomains={["a", "b", "c", "d"]}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
        keepBuffer={4}
      />
      <TileLayer
        url="https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png"
        subdomains={["a", "b", "c", "d"]}
        keepBuffer={4}
        className="climatology-map-labels"
      />
      {markers.map(({ spot, icon, kt }) => (
        <Marker key={spot.id} position={[spot.lat, spot.lon]} icon={icon}>
          <Popup>
            <div style={{ minWidth: 160 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{spot.name}</div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>{spot.country}</div>
              <div style={{ fontSize: 12, marginTop: 6 }}>
                <strong>{formatWindSpeed(kt, windUnit)}</strong> avg
              </div>
              <Link
                href={`/spots/${spot.id}`}
                style={{ fontSize: 11, color: "#a855f7", marginTop: 6, display: "inline-block" }}
              >
                View spot →
              </Link>
            </div>
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}
