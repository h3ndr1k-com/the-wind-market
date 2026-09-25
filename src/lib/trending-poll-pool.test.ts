import { describe, it, expect } from "vitest";
import type { KiteSpot } from "@/types";
import { buildTrendingPollOrder } from "./trending-poll-pool";

const spot = (id: string, extra: Partial<KiteSpot> = {}): KiteSpot =>
  ({
    id,
    locationSlug: id,
    name: id,
    country: "Test",
    lat: 0,
    lon: 0,
    conditions: ["flat"],
    skillLevels: ["intermediate"],
    bestMonths: [1],
    nearestAirport: "AAA",
    catalogTier: "A",
    ...extra,
  }) as KiteSpot;

describe("buildTrendingPollOrder", () => {
  it("puts priority windy destinations before generic Tier-A tail", () => {
    const spots = [
      spot("zz-tail"),
      spot("kalpitiya-lagoon", { lat: 8.24, lon: 79.74 }),
      spot("sal", { lat: 16.7, lon: -22.9 }),
    ];
    const order = buildTrendingPollOrder(spots, new Date(Date.UTC(2026, 8, 25)));
    const ids = order.map((s) => s.id);
    expect(ids.indexOf("kalpitiya-lagoon")).toBeLessThan(ids.indexOf("zz-tail"));
    expect(ids.indexOf("sal")).toBeLessThan(ids.indexOf("zz-tail"));
  });

  it("round-robins countries so one nation cannot occupy the whole head", () => {
    const spots = [
      spot("cv-a", { country: "Cape Verde" }),
      spot("cv-b", { country: "Cape Verde" }),
      spot("cv-c", { country: "Cape Verde" }),
      spot("kalpitiya-lagoon", { lat: 8.24, lon: 79.74, country: "Sri Lanka" }),
      spot("perth-pelican-point", { lat: -31.98, lon: 115.82, country: "Australia" }),
    ];
    const order = buildTrendingPollOrder(spots, new Date(Date.UTC(2026, 8, 25)));
    const head = order.slice(0, 3).map((s) => s.country);
    expect(new Set(head).size).toBeGreaterThanOrEqual(2);
  });
});
