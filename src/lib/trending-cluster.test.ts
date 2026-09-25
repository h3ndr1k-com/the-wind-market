import { describe, it, expect } from "vitest";
import {
  MAX_TRENDING_PER_COUNTRY,
  TRENDING_GEO_CLUSTER_KM,
  clusterTrendingByCountryGeo,
  trendingCountryKey,
} from "./trending-cluster";

function card(
  spotId: string,
  name: string,
  country: string,
  siblingNames: string[] = [],
) {
  return { spotId, name, country, siblingNames };
}

describe("trendingCountryKey", () => {
  it("treats Cabo Verde as Cape Verde", () => {
    expect(trendingCountryKey("Cape Verde")).toBe("cape verde");
    expect(trendingCountryKey("Cabo Verde")).toBe("cape verde");
  });
});

describe("clusterTrendingByCountryGeo", () => {
  const capeVerdeCoords = new Map([
    ["sal", { lat: 16.716667, lon: -22.933333 }],
    ["santa-maria-sal-kite", { lat: 16.598, lon: -22.905 }],
    ["cape-verde-boa-vista", { lat: 16.13, lon: -22.83 }],
    ["cape-verde-sao-vicente", { lat: 16.91, lon: -24.94 }],
  ]);

  it("collapses four Cape Verde locations to at most two distinct spots", () => {
    const cards = [
      card("sal", "Sal", "Cape Verde"),
      card("santa-maria-sal-kite", "Santa Maria (Sal)", "Cape Verde"),
      card("cape-verde-boa-vista", "Boa Vista", "Cape Verde"),
      card("cape-verde-sao-vicente", "São Vicente", "Cape Verde"),
    ];
    const out = clusterTrendingByCountryGeo(cards, capeVerdeCoords);
    expect(out.length).toBeLessThanOrEqual(MAX_TRENDING_PER_COUNTRY);
    expect(out.length).toBe(2);
    expect(out[0].spotId).toBe("sal");
    expect(out[0].siblingNames).toEqual(
      expect.arrayContaining(["Santa Maria (Sal)", "Boa Vista"]),
    );
    expect(out[1].spotId).toBe("cape-verde-sao-vicente");
  });

  it("keeps a second Cape Verde island when it is farther than the geo radius", () => {
    expect(TRENDING_GEO_CLUSTER_KM).toBe(150);
    const cards = [
      card("sal", "Sal", "Cape Verde"),
      card("cape-verde-sao-vicente", "São Vicente", "Cape Verde"),
    ];
    const out = clusterTrendingByCountryGeo(cards, capeVerdeCoords);
    expect(out.map((c) => c.spotId)).toEqual([
      "sal",
      "cape-verde-sao-vicente",
    ]);
  });

  it("does not let a third far-apart same-country spot through", () => {
    const coords = new Map([
      ["a", { lat: 0, lon: 0 }],
      ["b", { lat: 5, lon: 0 }],
      ["c", { lat: 10, lon: 0 }],
    ]);
    const cards = [
      card("a", "A", "Brazil"),
      card("b", "B", "Brazil"),
      card("c", "C", "Brazil"),
    ];
    const out = clusterTrendingByCountryGeo(cards, coords);
    expect(out).toHaveLength(2);
    expect(out.map((c) => c.spotId)).toEqual(["a", "b"]);
  });

  it("keeps distinct countries", () => {
    const coords = new Map([
      ["sal", { lat: 16.72, lon: -22.93 }],
      ["tarifa", { lat: 36.01, lon: -5.6 }],
      ["cumbuco", { lat: -3.62, lon: -38.76 }],
    ]);
    const cards = [
      card("sal", "Sal", "Cape Verde"),
      card("tarifa", "Tarifa", "Spain"),
      card("cumbuco", "Cumbuco", "Brazil"),
    ];
    const out = clusterTrendingByCountryGeo(cards, coords);
    expect(out).toHaveLength(3);
  });
});
