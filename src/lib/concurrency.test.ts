import { describe, expect, it } from "vitest";
import { createLimiter, createRatePacer, inflightDedupe } from "./concurrency";

describe("createLimiter", () => {
  it("never runs more than max tasks at once", async () => {
    let current = 0;
    let peak = 0;
    const limit = createLimiter(2);
    await Promise.all(
      Array.from({ length: 6 }, () =>
        limit(async () => {
          current += 1;
          peak = Math.max(peak, current);
          await new Promise((r) => setTimeout(r, 20));
          current -= 1;
        }),
      ),
    );
    expect(peak).toBeLessThanOrEqual(2);
  });
});

describe("inflightDedupe", () => {
  it("coalesces concurrent work for the same key", async () => {
    const map = new Map<string, Promise<number>>();
    let starts = 0;
    const start = () => {
      starts += 1;
      return new Promise<number>((r) => setTimeout(() => r(7), 30));
    };
    const [a, b] = await Promise.all([
      inflightDedupe(map, "k", start),
      inflightDedupe(map, "k", start),
    ]);
    expect(a).toBe(7);
    expect(b).toBe(7);
    expect(starts).toBe(1);
  });
});

describe("createRatePacer", () => {
  it("spaces call starts evenly at the configured rate", async () => {
    let clock = 1_000;
    const sleeps: number[] = [];
    const pace = createRatePacer(300, {
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await Promise.all([pace(), pace(), pace()]);
    expect(sleeps).toEqual([200, 400]);
    clock += 10_000;
    await pace();
    expect(sleeps).toEqual([200, 400]);
  });
});
