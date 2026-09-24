import { describe, expect, it } from "vitest";
import {
  parseTrendingCardsPayload,
  trendingHoldUntil,
} from "./trending-store";
import { TRENDING_HOLD_MS } from "./trending-window";

describe("parseTrendingCardsPayload", () => {
  const valid = {
    spotId: "tarifa",
    destinationId: "tarifa",
    name: "Tarifa",
    country: "Spain",
    skillLevels: ["intermediate"],
    conditions: ["chop"],
    windValueStars: 4.6,
    avgWindSpeedKts: 21.2,
    siblingNames: ["Valdevaqueros"],
    nearestAirport: "XRY",
    beginnerFriendly: false,
    kiteableDays: 3,
  };

  it("accepts a well-formed card list", () => {
    const cards = parseTrendingCardsPayload([valid]);
    expect(cards).toHaveLength(1);
    expect(cards![0].spotId).toBe("tarifa");
    expect(cards![0].kiteableDays).toBe(3);
  });

  it("rejects malformed payloads", () => {
    expect(parseTrendingCardsPayload(null)).toBeNull();
    expect(parseTrendingCardsPayload([{ ...valid, spotId: "" }])).toBeNull();
    expect(parseTrendingCardsPayload([{ name: "x" }])).toBeNull();
  });
});

describe("trendingHoldUntil", () => {
  it("holds for three days", () => {
    const from = new Date("2026-09-10T04:00:00Z");
    expect(trendingHoldUntil(from).getTime() - from.getTime()).toBe(
      TRENDING_HOLD_MS,
    );
  });
});
