import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/alerts", () => ({
  listAlertsDue: vi.fn(async () => []),
  snoozeAlert: vi.fn(),
}));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/alerts/check/route";

function cronReq(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/alerts/check", {
    headers,
  });
}

describe("GET /api/alerts/check cron auth", () => {
  const original = process.env.CRON_SECRET;

  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("fails closed without CRON_SECRET even if x-vercel-cron is spoofed", async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(cronReq({ "x-vercel-cron": "1" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "cron_unconfigured" });
  });

  it("rejects a wrong bearer and accepts the configured secret", async () => {
    process.env.CRON_SECRET = "cron-test-secret";
    const wrong = await GET(cronReq({ authorization: "Bearer nope" }));
    expect(wrong.status).toBe(401);

    const ok = await GET(cronReq({ authorization: "Bearer cron-test-secret" }));
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.ok).toBe(true);
    expect(body.evaluated).toBe(0);
  });
});
