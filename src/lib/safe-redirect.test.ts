import { describe, expect, it } from "vitest";
import { safeInternalPath } from "./safe-redirect";

describe("safeInternalPath", () => {
  it("accepts normal internal paths", () => {
    expect(safeInternalPath("/")).toBe("/");
    expect(safeInternalPath("/profile")).toBe("/profile");
    expect(safeInternalPath("/deals?x=1")).toBe("/deals?x=1");
  });

  it("rejects open-redirect shapes including backslash bypass", () => {
    expect(safeInternalPath("//evil.com")).toBeNull();
    expect(safeInternalPath("/\\evil.com")).toBeNull();
    expect(safeInternalPath("https://evil.com")).toBeNull();
    expect(safeInternalPath("")).toBeNull();
    expect(safeInternalPath(null)).toBeNull();
  });

  it("rejects auth-loop destinations", () => {
    expect(safeInternalPath("/login")).toBeNull();
    expect(safeInternalPath("/login?from=/")).toBeNull();
    expect(safeInternalPath("/welcome")).toBeNull();
  });
});
