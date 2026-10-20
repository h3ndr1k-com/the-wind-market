import { describe, expect, it, vi, beforeEach } from "vitest";

const rolling = vi.hoisted(() => ({
  median: null as number | null,
  sampleCount: 0,
}));

vi.mock("@/lib/flight-price-history", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/flight-price-history")>();
  return {
    ...actual,
    getRollingMedian: vi.fn(async () => ({
      median: rolling.median,
      sampleCount: rolling.sampleCount,
    })),
  };
});

const tpBaseline = vi.hoisted(() => ({ value: null as number | null }));

vi.mock("@/lib/travelpayouts", () => ({
  TRAVELPAYOUTS_CONFIGURED: true,
  getBaseline: vi.fn(async () =>
    tpBaseline.value != null
      ? { typicalValue: tpBaseline.value, cheapestSeen: tpBaseline.value, currency: "USD" }
      : null,
  ),
}));

vi.mock("@/lib/price-estimate", () => ({
  estimateRouteFareUsd: vi.fn(() => 880),
}));

import { resolveRouteTypical } from "./route-typical";

describe("resolveRouteTypical", () => {
  beforeEach(() => {
    rolling.median = null;
    rolling.sampleCount = 0;
    tpBaseline.value = null;
  });

  it("uses observed history when enough samples exist", async () => {
    rolling.median = 1000;
    rolling.sampleCount = 5;
    const r = await resolveRouteTypical("BER", "LHR", 700, {
      departDate: "2026-06-01",
    });
    expect(r.typicalSource).toBe("history");
    expect(r.median90d).toBe(1000);
    expect(r.discountPct).toBe(30);
  });

  it("keeps thin observed history instead of replacing it with a baseline", async () => {
    rolling.sampleCount = 1;
    rolling.median = 900;
    tpBaseline.value = 1200;
    const r = await resolveRouteTypical("BER", "LHR", 800, {
      departDate: "2026-06-01",
    });
    expect(r.typicalSource).toBe("history");
    expect(r.median90d).toBe(900);
    expect(r.isDeal).toBe(false);
    expect(r.discountPct).toBe(0);
  });

  it("falls back to Travelpayouts baseline when there is no history median", async () => {
    tpBaseline.value = 1200;
    const r = await resolveRouteTypical("BER", "LHR", 800, {
      departDate: "2026-06-01",
    });
    expect(r.typicalSource).toBe("baseline");
    expect(r.median90d).toBe(1200);
  });

  it("falls back to distance estimate when no history or baseline", async () => {
    const r = await resolveRouteTypical("BER", "LHR", 800, {
      departDate: "2026-06-01",
    });
    expect(r.typicalSource).toBe("estimate");
    expect(r.median90d).toBe(880);
  });
});

