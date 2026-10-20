import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/spots-db", () => ({ getAllSpots: async () => [], getSpotsByIds: () => [] }));
vi.mock("@/lib/wind-api", () => ({ fetchCachedWindForecasts: async () => new Map(), fetchAllWindForecasts: async () => new Map() }));
import { GET } from "./route";
import { clearTrendingCache, getCachedTrendingCards } from "@/lib/trending-cache";
describe("trending outage recovery", () => {
  afterEach(clearTrendingCache);
  it("does not cache an empty result for a day", async () => {
    const response = await GET(new Request("http://localhost/api/trending"));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(getCachedTrendingCards("kite")).toBeNull();
  });
});
