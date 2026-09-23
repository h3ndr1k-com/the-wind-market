import { afterEach, describe, expect, it } from "vitest";
import { consumeRateLimit, __resetMemoryRateLimits } from "./durable-rate-limit";

describe("consumeRateLimit memory fallback", () => {
  afterEach(() => {
    __resetMemoryRateLimits();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it("allows up to the limit then denies inside the window", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const first = await consumeRateLimit("t:a", 2, 60_000);
    const second = await consumeRateLimit("t:a", 2, 60_000);
    const third = await consumeRateLimit("t:a", 2, 60_000);

    expect(first.allowed).toBe(true);
    expect(first.backend).toBe("memory");
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });

  it("fail-closes when durable is required but Supabase is missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const closed = await consumeRateLimit("paid:x", 10, 60_000, {
      requireDurable: true,
    });
    expect(closed.allowed).toBe(false);
    expect(closed.backend).toBe("unavailable");
  });
});
