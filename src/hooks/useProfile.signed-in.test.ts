import { describe, expect, it } from "vitest";
import { shouldLoadProfileOnSignedIn } from "./useProfile";

describe("shouldLoadProfileOnSignedIn", () => {
  it("skips SIGNED_IN for the user whose profile load already started", () => {
    expect(shouldLoadProfileOnSignedIn("user-1", "user-1")).toBe(false);
  });
  it("loads for a first sign-in or a different account", () => {
    expect(shouldLoadProfileOnSignedIn("user-1", null)).toBe(true);
    expect(shouldLoadProfileOnSignedIn("user-2", "user-1")).toBe(true);
  });
});
