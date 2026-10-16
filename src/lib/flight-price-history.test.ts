import { describe, expect, it, vi } from "vitest";

const observations = vi.hoisted(() => [
  { amount: 100, currency: "USD" },
  { amount: 200, currency: "USD" },
  { amount: 10000, currency: "JPY" },
]);

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => {
      let rows = observations;
      const query = {
        select: () => query,
        eq: (field: string, value: string) => {
          if (field === "currency") rows = rows.filter((row) => row.currency === value);
          return query;
        },
        gte: () => query,
        neq: () => query,
        order: async () => ({ data: rows, error: null }),
      };
      return query;
    },
  }),
}));

import { getRollingMedian } from "./flight-price-history";

describe("typical route price currency", () => {
  it("computes the USD route median without mixing foreign-currency observations", async () => {
    expect(await getRollingMedian("YUL", "CUR", 90)).toEqual({ median: 150, sampleCount: 2 });
  });
});
