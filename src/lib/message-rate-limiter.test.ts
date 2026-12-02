import { beforeEach, describe, expect, it, vi } from "vitest";

const consumeRateLimit = vi.fn();
vi.mock("@/lib/durable-rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => consumeRateLimit(...args),
}));

import {
  checkConvoCreateRateLimit,
  checkMessageRateLimit,
  checkMessageRequestNotifyRateLimit,
} from "./message-rate-limiter";

describe("checkMessageRequestNotifyRateLimit", () => {
  it("allows the first notify then cools down per conversation", () => {
    const id = `convo-${Math.random()}`;
    expect(checkMessageRequestNotifyRateLimit(id).allowed).toBe(true);
    expect(checkMessageRequestNotifyRateLimit(id).allowed).toBe(false);
    expect(checkMessageRequestNotifyRateLimit(`other-${id}`).allowed).toBe(true);
  });
});

describe("durable messaging rate limits", () => {
  beforeEach(() => {
    consumeRateLimit.mockReset();
    consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterSec: 0 });
  });

  it("keys message and convo limits separately", async () => {
    await checkMessageRateLimit("user-1");
    await checkConvoCreateRateLimit("user-1");
    expect(consumeRateLimit).toHaveBeenCalledWith("msg:user:user-1", 30, 60_000, {
      requireDurable: false,
    });
    expect(consumeRateLimit).toHaveBeenCalledWith("msg:convo:user-1", 10, 60_000, {
      requireDurable: false,
    });
  });
});
