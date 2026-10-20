import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const consume = vi.fn();
vi.mock("@/lib/durable-rate-limit", () => ({ consumeRateLimit: (...args: unknown[]) => consume(...args) }));
import { guardProviderRequest, consumeProviderCall } from "./provider-budget";
describe("provider spend controls", () => {
  beforeEach(() => { consume.mockReset(); consume.mockResolvedValue({ allowed: true, backend: "durable" }); });
  afterEach(() => vi.unstubAllEnvs());
  it("ignores spoofed forwarding identities and requires shared storage for paid work", async () => {
    vi.stubEnv("DUFFEL_ACCESS_TOKEN", "test-only-value");
    for (const ip of ["1.1.1.1", "2.2.2.2"]) {
      await guardProviderRequest(new Request("https://example.test", { headers: { "x-forwarded-for": ip } }), "flights");
    }
    expect(consume.mock.calls.map(c => c[0])).toEqual(["provider:flights:client:untrusted", "provider:flights:client:untrusted"]);
    expect(consume).toHaveBeenCalledWith(expect.any(String), 120, 60000, { requireDurable: true });
  });
  it("fails closed when shared storage is unavailable", async () => {
    consume.mockResolvedValue({ allowed: false, backend: "unavailable", retryAfterSec: 60 });
    expect((await guardProviderRequest(new Request("https://example.test"), "ai"))?.status).toBe(503);
    expect(await consumeProviderCall("duffel")).toBe(false);
  });
  it("shares outbound budgets across concurrent callers and stops on exhaustion", async () => {
    let minute = 0;
    consume.mockImplementation(async (key: string) => ({ allowed: !key.endsWith(":minute") || ++minute <= 2, backend: "durable", retryAfterSec: 60 }));
    expect(await Promise.all(Array.from({ length: 5 }, () => consumeProviderCall("duffel")))).toEqual([true, true, false, false, false]);
    expect(consume.mock.calls.every(c => c[3].requireDurable)).toBe(true);
  });
  it("allows a normal 40-card burst and keeps separate AI daily limits", async () => {
    for (let i = 0; i < 40; i++) expect(await guardProviderRequest(new Request("https://example.test"), "flights")).toBeNull();
    await guardProviderRequest(new Request("https://example.test"), "ai");
    expect(consume).toHaveBeenCalledWith("provider:ai:daily:untrusted", 30, 86400000, expect.any(Object));
  });
});
