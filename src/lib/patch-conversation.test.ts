import { describe, expect, it } from "vitest";
import { respondErrorMessage } from "./patch-conversation";

describe("respondErrorMessage", () => {
  it("keeps a generic fallback when there is no detail", () => {
    expect(respondErrorMessage(new Error("failed"))).toBe(
      "Couldn't update the request. Try again.",
    );
    expect(respondErrorMessage("nope")).toBe("Couldn't update the request. Try again.");
  });

  it("surfaces the server error code", () => {
    expect(respondErrorMessage(new Error("not_allowed: only_recipient_can_respond"))).toBe(
      "Couldn't update the request (not_allowed: only_recipient_can_respond). Try again.",
    );
  });
});
