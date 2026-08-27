import { afterEach, describe, expect, it, vi } from "vitest";

describe("getMapBasemap", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("falls back to OSM (no CARTO watermark) when no key is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_CARTO_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "");
    vi.resetModules();
    const { getMapBasemap } = await import("./map-tiles");
    const basemap = getMapBasemap("spot");
    expect(basemap.containerClass).toBe("map-tiles-osm");
    expect(basemap.layers[0].url).toContain("tile.openstreetmap.org");
    expect(basemap.layers.some((l) => l.url.includes("basemaps.cartocdn.com"))).toBe(
      false,
    );
  });

  it("uses CARTO dark tiles with ?key= when NEXT_PUBLIC_CARTO_API_KEY is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_CARTO_API_KEY", "test-carto-key");
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "");
    vi.resetModules();
    const { getMapBasemap } = await import("./map-tiles");
    const spot = getMapBasemap("spot");
    expect(spot.containerClass).toBe("map-tiles-dark-provider");
    expect(spot.layers[0].url).toContain("basemaps.cartocdn.com/dark_all/");
    expect(spot.layers[0].url).toContain("key=test-carto-key");

    const climate = getMapBasemap("climatology");
    expect(climate.layers).toHaveLength(2);
    expect(climate.layers[0].url).toContain("dark_nolabels");
    expect(climate.layers[1].url).toContain("dark_only_labels");
    expect(climate.layers[1].className).toBe("climatology-map-labels");
  });

  it("uses Mapbox dark-v11 when only NEXT_PUBLIC_MAPBOX_TOKEN is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_CARTO_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_MAPBOX_TOKEN", "pk.test");
    vi.resetModules();
    const { getMapBasemap } = await import("./map-tiles");
    const basemap = getMapBasemap("spot");
    expect(basemap.containerClass).toBe("map-tiles-dark-provider");
    expect(basemap.layers[0].url).toContain("api.mapbox.com/styles/v1/mapbox/dark-v11");
    expect(basemap.layers[0].url).toContain("access_token=pk.test");
  });
});
