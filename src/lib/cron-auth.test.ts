import { afterEach, describe, expect, it } from "vitest";
import { authorizeCron } from "./cron-auth";

function req(headers: Record<string, string> = {}): Request {
  return new Request("https://example.test/api/cron/warm-prices", { headers });
}

describe("authorizeCron", () => {
  const original = process.env.CRON_SECRET;

  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("rejects when CRON_SECRET is missing, including a spoofed x-vercel-cron header", () => {
    delete process.env.CRON_SECRET;
    const missing = authorizeCron(req({ "x-vercel-cron": "1" }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.status).toBe(503);
      expect(missing.error).toBe("cron_unconfigured");
    }
  });

  it("rejects a missing or wrong bearer when the secret is configured", () => {
    process.env.CRON_SECRET = "s3cret";
    expect(authorizeCron(req()).ok).toBe(false);
    expect(authorizeCron(req({ "x-vercel-cron": "1" })).ok).toBe(false);
    expect(authorizeCron(req({ authorization: "Bearer wrong" })).ok).toBe(false);
    expect(authorizeCron(req({ authorization: "s3cret" })).ok).toBe(false);
  });

  it("accepts the matching bearer", () => {
    process.env.CRON_SECRET = "s3cret";
    const ok = authorizeCron(req({ authorization: "Bearer s3cret" }));
    expect(ok).toEqual({ ok: true });
  });
});
