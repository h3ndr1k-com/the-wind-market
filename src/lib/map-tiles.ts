// Leaflet raster basemap. CARTO's dark_* CDN watermarks every tile with
// "API KEY REQUIRED" unless `?key=` is present (free key:
// https://carto.com/basemaps/apikey). When no key is configured we must not
// hit that CDN — the watermark is worse than a plainer OSM fallback.

export type TileLayerConfig = {
  url: string;
  subdomains?: string[];
  attribution?: string;
  className?: string;
  keepBuffer?: number;
};

export type MapBasemap = {
  layers: TileLayerConfig[];
  /** Class on MapContainer — drives light/dark CSS invert in globals.css. */
  containerClass: "map-tiles-osm" | "map-tiles-dark-provider";
};

const OSM_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const CARTO_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';
const MAPBOX_ATTR =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://www.mapbox.com/about/maps/">Mapbox</a>';

function cartoKey(): string | undefined {
  const key = process.env.NEXT_PUBLIC_CARTO_API_KEY?.trim();
  return key || undefined;
}

function mapboxToken(): string | undefined {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim();
  return token || undefined;
}

function cartoUrl(style: string, key: string): string {
  return `https://{s}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}`;
}

const OSM_FALLBACK: MapBasemap = {
  containerClass: "map-tiles-osm",
  layers: [
    {
      url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      subdomains: ["a", "b", "c"],
      attribution: OSM_ATTR,
      keepBuffer: 4,
    },
  ],
};

export function getMapBasemap(kind: "spot" | "climatology" = "spot"): MapBasemap {
  const key = cartoKey();
  if (key) {
    if (kind === "climatology") {
      return {
        containerClass: "map-tiles-dark-provider",
        layers: [
          {
            url: cartoUrl("dark_nolabels", key),
            subdomains: ["a", "b", "c", "d"],
            attribution: CARTO_ATTR,
            keepBuffer: 4,
          },
          {
            url: cartoUrl("dark_only_labels", key),
            subdomains: ["a", "b", "c", "d"],
            className: "climatology-map-labels",
            keepBuffer: 4,
          },
        ],
      };
    }
    return {
      containerClass: "map-tiles-dark-provider",
      layers: [
        {
          url: cartoUrl("dark_all", key),
          subdomains: ["a", "b", "c", "d"],
          attribution: CARTO_ATTR,
          keepBuffer: 4,
        },
      ],
    };
  }

  const token = mapboxToken();
  if (token) {
    return {
      containerClass: "map-tiles-dark-provider",
      layers: [
        {
          url: `https://api.mapbox.com/styles/v1/mapbox/dark-v11/tiles/256/{z}/{x}/{y}@2x?access_token=${encodeURIComponent(token)}`,
          attribution: MAPBOX_ATTR,
          keepBuffer: 4,
        },
      ],
    };
  }

  return OSM_FALLBACK;
}
