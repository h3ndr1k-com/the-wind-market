import { describe, expect, it } from "vitest";
import { respondErrorMessage, sendErrorMessage } from "./message-errors";

describe("sendErrorMessage", () => {
  it("explains rate limit, pending/RLS, and unconfigured auth", () => {
    expect(sendErrorMessage(new Error("rate_limited"))).toMatch(/minute/i);
    expect(sendErrorMessage(new Error("not_allowed"))).toMatch(/accepted first/i);
    expect(sendErrorMessage(new Error("auth_unconfigured"))).toMatch(/isn't available/i);
  });
});

describe("respondErrorMessage", () => {
  it("explains not_allowed and auth_unconfigured", () => {
    expect(respondErrorMessage(new Error("not_allowed: only_recipient_can_respond"))).toMatch(
      /can't respond/i,
    );
    expect(respondErrorMessage(new Error("auth_unconfigured"))).toMatch(/isn't available/i);
  });
});
