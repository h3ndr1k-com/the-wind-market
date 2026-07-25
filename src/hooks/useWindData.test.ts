import { describe, it, expect } from "vitest";
import { windSeedState, getCachedFromMemory } from "./useWindData";
import type { HourlyWind } from "@/types";

const hour = (kts: number): HourlyWind => ({
  time: "2026-07-25T12:00",
  windSpeedKts: kts,
  windDirectionDeg: 180,
  gustSpeedKts: kts + 4,
});

const warm = (): Map<string, HourlyWind[]> => new Map([["tarifa", [hour(20)]]]);

describe("windSeedState", () => {
  // The regression: a warm remount used to report loading=true for one commit
  // before the effect corrected it, which armed /deals' 400ms loader over data
  // already in memory. Warm must mean loading=false in the same render.
  it("reports not-loading when the memory cache is warm", () => {
    const cached = warm();
    expect(windSeedState(1, cached)).toEqual({ forecasts: cached, loading: false });
  });

  it("reports loading on a cold cache with ids to fetch", () => {
    expect(windSeedState(3, null)).toEqual({ forecasts: null, loading: true });
  });

  // Empty id list must never show a loader — callers render a climatology-only
  // view and would otherwise hang behind a spinner with nothing in flight.
  it("never loads with an empty id list", () => {
    expect(windSeedState(0, null)).toEqual({ forecasts: null, loading: false });
  });
});

describe("getCachedFromMemory", () => {
  // Hydration safety: the server and a cold client must agree. A miss here is
  // what keeps first paint identical across both.
  it("misses for a key that was never cached", () => {
    expect(getCachedFromMemory("never-cached-key")).toBeNull();
  });
});
