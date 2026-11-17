import { describe, expect, it, vi } from "vitest";

const upsert = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/wind-cache", () => ({
  getCachedWindForecasts: vi.fn(async () => new Map()),
  getStaleWindForecasts: vi.fn(async () => new Map()),
  readWindForecastsForServe: vi.fn(),
  upsertWindForecastsBatch: upsert,
}));

import { WindWriteBuffer } from "@/lib/wind-api";

const hour = [{ time: "2026-11-17T12:00", windSpeedKts: 18, windDirectionDeg: 90, gustSpeedKts: 22 }];

describe("WindWriteBuffer", () => {
  it("writes full batches as they fill and the tail on flush", async () => {
    upsert.mockClear();
    const buf = new WindWriteBuffer(25);
    for (let i = 0; i < 60; i++) buf.add(`spot-${i}`, hour);
    expect(upsert).toHaveBeenCalledTimes(2);
    await buf.flush();
    expect(upsert).toHaveBeenCalledTimes(3);
    const sizes = upsert.mock.calls.map((c) => (c as unknown as [unknown[]])[0].length);
    expect(sizes).toEqual([25, 25, 10]);
    expect(buf.written).toBe(60);
  });

  it("skips empty forecasts and does not write on an empty flush", async () => {
    upsert.mockClear();
    const buf = new WindWriteBuffer(25);
    buf.add("failed-spot", []);
    await buf.flush();
    expect(upsert).not.toHaveBeenCalled();
  });
});
