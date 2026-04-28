"use client";

interface SpotMapProps {
  lat: number;
  lng: number;
  name: string;
  // Half-side of the bounding box in degrees. ~0.05 ≈ 5 km — keeps the
  // coastline + immediate ocean visible while still locating the pin.
  zoomDelta?: number;
  className?: string;
}

// OpenStreetMap iframe — free, no API key, no bundle weight. Renders a
// pannable map with a marker at (lat, lng). The bbox is computed so the
// pin sits in the middle and the user sees about 10 km of context.
export function SpotMap({
  lat,
  lng,
  name,
  zoomDelta = 0.05,
  className = "",
}: SpotMapProps) {
  const minLon = lng - zoomDelta;
  const minLat = lat - zoomDelta;
  const maxLon = lng + zoomDelta;
  const maxLat = lat + zoomDelta;
  const bbox = `${minLon},${minLat},${maxLon},${maxLat}`;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(
    bbox,
  )}&layer=mapnik&marker=${lat},${lng}`;

  return (
    <iframe
      src={src}
      title={`Map of ${name}`}
      className={className}
      loading="lazy"
      style={{ border: 0 }}
    />
  );
}
