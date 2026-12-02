import { describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
vi.mock("@/lib/durable-rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));

import { checkAuthRateLimit } from "./auth-rate-limiter";

describe("checkAuthRateLimit round trips", () => {
  it("starts the client and email bucket RPCs together, not one after the other", async () => {
    const releases: Array<() => void> = [];
    consumeRateLimit.mockImplementation(
      () =>
        new Promise((resolve) => {
          releases.push(() => resolve({ allowed: true, count: 1, retryAfterSec: 0 }));
        }),
    );
    const pending = checkAuthRateLimit("client-a", "user@example.com");
    await Promise.resolve();
    // Both RPCs are in flight before either has answered.
    expect(consumeRateLimit).toHaveBeenCalledTimes(2);
    releases.forEach((release) => release());
    await expect(pending).resolves.toEqual({ allowed: true });
  });

  it("denies when either bucket denies, with that bucket's retry-after", async () => {
    consumeRateLimit.mockReset();
    consumeRateLimit
      .mockResolvedValueOnce({ allowed: true, count: 1, retryAfterSec: 0 })
      .mockResolvedValueOnce({ allowed: false, count: 6, retryAfterSec: 321 });
    await expect(checkAuthRateLimit("client-a", "user@example.com")).resolves.toEqual({
      allowed: false,
      retryAfter: 321,
    });
  });
});
