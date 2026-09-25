import { describe, expect, it } from "vitest";
import { checkMessageRequestNotifyRateLimit } from "./message-rate-limiter";

describe("checkMessageRequestNotifyRateLimit", () => {
  it("allows the first notify then cools down per conversation", () => {
    const id = `convo-${Math.random()}`;
    expect(checkMessageRequestNotifyRateLimit(id).allowed).toBe(true);
    expect(checkMessageRequestNotifyRateLimit(id).allowed).toBe(false);
    expect(checkMessageRequestNotifyRateLimit(`other-${id}`).allowed).toBe(true);
  });
});
