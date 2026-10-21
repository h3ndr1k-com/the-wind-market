import { afterEach, describe, expect, it, vi } from "vitest";

const fromMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: fromMock,
  }),
}));

describe("wind-cache DB backoff", () => {
  afterEach(async () => {
    vi.resetModules();
    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();
  });

  it("backs off after read errors instead of hammering retries", async () => {
    const result = Promise.resolve({
      data: null,
      error: { message: "too many connections" },
    });
    const builder = {
      abortSignal: () => builder,
      then: result.then.bind(result),
    };
    fromMock.mockReturnValue({
      select: () => ({
        in: () => builder,
      }),
    });

    const mod = await import("./wind-cache");
    mod.resetWindCacheBackoffForTests();

    await mod.readWindForecastsForServe(["a", "b"]);
    expect(mod.isWindCacheInBackoff()).toBe(true);

    fromMock.mockClear();
    await mod.readWindForecastsForServe(["c"]);
    expect(fromMock).not.toHaveBeenCalled();
  });
});

