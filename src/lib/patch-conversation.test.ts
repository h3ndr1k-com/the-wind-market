import { describe, expect, it } from "vitest";
import { respondErrorMessage } from "./patch-conversation";

describe("respondErrorMessage", () => {
  it("keeps a generic fallback when there is no detail", () => {
    expect(respondErrorMessage(new Error("failed"))).toBe(
      "Couldn't update the request. Try again.",
    );
    expect(respondErrorMessage("nope")).toBe("Couldn't update the request. Try again.");
  });

  it("maps not_allowed to clear recipient-only copy", () => {
    expect(respondErrorMessage(new Error("not_allowed: only_recipient_can_respond"))).toBe(
      "You can't respond to this request.",
    );
  });
});
