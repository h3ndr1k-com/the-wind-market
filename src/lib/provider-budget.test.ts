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
  it("caps a trusted client per day and holds live requests to a tighter burst", async () => {
    vi.stubEnv("VERCEL", "1");
    const req = () => new Request("https://example.test", { headers: { "x-vercel-forwarded-for": "203.0.113.7" } });
    expect(await guardProviderRequest(req(), "flights")).toBeNull();
    expect(consume.mock.calls.map(c => [c[0], c[1], c[2]])).toEqual([
      ["provider:flights:client:ip:203.0.113.7", 120, 60000],
      ["provider:flights:daily:ip:203.0.113.7", 1500, 86400000],
    ]);
    consume.mockClear();
    expect(await guardProviderRequest(req(), "flights", { live: true })).toBeNull();
    expect(consume.mock.calls.map(c => [c[0], c[1], c[2]])).toEqual([
      ["provider:flights:client:ip:203.0.113.7", 120, 60000],
      ["provider:flights:live:ip:203.0.113.7", 20, 60000],
      ["provider:flights:daily:ip:203.0.113.7", 1500, 86400000],
    ]);
  });
  it("rejects with 429 once the daily or live ceiling is spent", async () => {
    vi.stubEnv("VERCEL", "1");
    const req = () => new Request("https://example.test", { headers: { "x-vercel-forwarded-for": "203.0.113.7" } });
    consume.mockImplementation(async (key: string) => ({ allowed: !key.includes(":daily:"), backend: "durable", retryAfterSec: 3600 }));
    const daily = await guardProviderRequest(req(), "flights");
    expect(daily?.status).toBe(429);
    expect(daily?.headers.get("Retry-After")).toBe("3600");
    consume.mockImplementation(async (key: string) => ({ allowed: !key.includes(":live:"), backend: "durable", retryAfterSec: 30 }));
    expect((await guardProviderRequest(req(), "flights", { live: true }))?.status).toBe(429);
    expect(await guardProviderRequest(req(), "flights")).toBeNull();
  });
  it("keeps the shared untrusted bucket on the burst limit only", async () => {
    await guardProviderRequest(new Request("https://example.test"), "flights", { live: true });
    expect(consume.mock.calls.map(c => c[0])).toEqual(["provider:flights:client:untrusted"]);
  });
  it("allows a normal 40-card burst and keeps separate AI daily limits", async () => {
    for (let i = 0; i < 40; i++) expect(await guardProviderRequest(new Request("https://example.test"), "flights")).toBeNull();
    await guardProviderRequest(new Request("https://example.test"), "ai");
    expect(consume).toHaveBeenCalledWith("provider:ai:daily:untrusted", 30, 86400000, expect.any(Object));
  });
});
