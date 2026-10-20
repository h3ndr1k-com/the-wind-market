import { afterEach, describe, expect, it, vi } from "vitest";
const budget = vi.fn<(provider: string) => Promise<boolean>>().mockResolvedValue(false);
vi.mock("@/lib/provider-budget", () => ({ consumeProviderCall: (...args: [string]) => budget(...args) }));
describe("outbound budgets", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); budget.mockClear(); });
  it("does not call Duffel when the shared budget is unavailable", async () => {
    vi.stubEnv("DUFFEL_ACCESS_TOKEN", "duffel_live_test_fixture");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const { fetchCheapestPrice } = await import("./flight-api");
    const depart = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await expect(fetchCheapestPrice("YUL", "AGP", depart, undefined, 1, "USD", null, { forceLive: true })).rejects.toThrow("flight_api_unavailable");
    expect(budget).toHaveBeenCalledWith("duffel");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not call Travelpayouts when the shared budget is unavailable", async () => {
    vi.stubEnv("TRAVELPAYOUTS_TOKEN", "test_fixture");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const { getCurrentCached } = await import("./travelpayouts");
    expect(await getCurrentCached("YUL", "AGP", "2027-01-01")).toBeNull();
    expect(budget).toHaveBeenCalledWith("travelpayouts");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("also blocks the alternate async Duffel pricing path", async () => {
    vi.stubEnv("DUFFEL_ACCESS_TOKEN", "duffel_live_test_fixture");
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const { getLiveOffer } = await import("./duffel");
    expect(await getLiveOffer("YUL", "AGP", "2027-01-01")).toBeNull();
    expect(budget).toHaveBeenCalledWith("duffel");
    expect(fetch).not.toHaveBeenCalled();
  });

});
