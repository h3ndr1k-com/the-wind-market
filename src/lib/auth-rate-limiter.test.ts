import { afterEach, describe, expect, it } from "vitest";
import { checkAuthRateLimit } from "./auth-rate-limiter";
import { __resetMemoryRateLimits } from "./durable-rate-limit";

describe("checkAuthRateLimit", () => {
  afterEach(() => {
    __resetMemoryRateLimits();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it("fails open to memory when durable Supabase is unset (prod URL alone must not 503 login)", async () => {
    // Mirrors production: public URL is set, but durable RPC may be unreachable.
    // Auth must still allow attempts (memory backend), not return unavailable.
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const first = await checkAuthRateLimit("client-a", "user@example.com");
    expect(first.allowed).toBe(true);
    expect("unavailable" in first).toBe(false);
  });

  it("still enforces the per-email cap in the memory fallback", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const email = "brute@example.com";
    for (let i = 0; i < 5; i++) {
      expect((await checkAuthRateLimit(`ip-${i}`, email)).allowed).toBe(true);
    }
    expect((await checkAuthRateLimit("ip-other", email)).allowed).toBe(false);
  });
});
