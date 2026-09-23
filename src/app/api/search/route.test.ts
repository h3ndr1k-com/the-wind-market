import { afterEach, describe, expect, it, vi } from "vitest";

const priceCandidates = vi.fn();
const consumeRateLimit = vi.fn();

vi.mock("@/lib/pricing", () => ({
  priceCandidates: (...args: unknown[]) => priceCandidates(...args),
}));

vi.mock("@/lib/durable-rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));

vi.mock("@/lib/spots-db", () => ({
  getAllSpots: vi.fn(async () => []),
}));

vi.mock("@/lib/wind-api", () => ({
  fetchCachedWindForecasts: vi.fn(async () => new Map()),
}));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/search/route";

function searchReq(headers: Record<string, string> = {}) {
  return new NextRequest(
    "http://localhost/api/search?origin=YUL&depart=2026-08-10&return=2026-08-17",
    { headers },
  );
}

describe("GET /api/search budgets", () => {
  afterEach(() => {
    priceCandidates.mockReset();
    consumeRateLimit.mockReset();
    delete process.env.DUFFEL_ACCESS_TOKEN;
    delete process.env.TRAVELPAYOUTS_TOKEN;
  });

  it("rejects before priceCandidates when the per-client budget is exhausted", async () => {
    consumeRateLimit.mockResolvedValue({
      allowed: false,
      count: 99,
      retryAfterSec: 42,
      backend: "memory",
    });
    priceCandidates.mockImplementation(async () => {
      throw new Error("priceCandidates must not run when rate limited");
    });

    const res = await GET(searchReq({ "x-real-ip": "203.0.113.9" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(priceCandidates).not.toHaveBeenCalled();
  });

  it("does not treat spoofed X-Forwarded-For as a unique identity", async () => {
    consumeRateLimit.mockResolvedValue({
      allowed: false,
      count: 99,
      retryAfterSec: 10,
      backend: "memory",
    });

    await GET(searchReq({ "x-forwarded-for": "198.51.100.1" }));
    const key = consumeRateLimit.mock.calls[0]?.[0] as string;
    expect(key).toBe("search:untrusted");
  });
});
