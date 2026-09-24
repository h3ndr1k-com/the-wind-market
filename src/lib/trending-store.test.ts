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
    minRideableKts: 20,
    maxRideableKts: 25,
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
    expect(cards![0].minRideableKts).toBe(20);
    expect(cards![0].maxRideableKts).toBe(25);
  });

  it("fills min–max from the average when older snapshots omit them", () => {
    const legacy = {
      spotId: valid.spotId,
      destinationId: valid.destinationId,
      name: valid.name,
      country: valid.country,
      skillLevels: valid.skillLevels,
      conditions: valid.conditions,
      windValueStars: valid.windValueStars,
      avgWindSpeedKts: valid.avgWindSpeedKts,
      siblingNames: valid.siblingNames,
      nearestAirport: valid.nearestAirport,
      beginnerFriendly: valid.beginnerFriendly,
      kiteableDays: valid.kiteableDays,
    };
    const cards = parseTrendingCardsPayload([legacy]);
    expect(cards![0].minRideableKts).toBe(21.2);
    expect(cards![0].maxRideableKts).toBe(21.2);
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
