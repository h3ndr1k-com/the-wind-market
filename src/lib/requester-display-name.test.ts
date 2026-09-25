import { describe, expect, it } from "vitest";
import { FELLOW_KITER, firstName, requesterLabel } from "./requester-display-name";

describe("firstName", () => {
  it("returns the first token", () => {
    expect(firstName("Hendrik Kaiser")).toBe("Hendrik");
  });

  it("returns empty for blank input", () => {
    expect(firstName("")).toBe("");
    expect(firstName("   ")).toBe("");
  });
});

describe("requesterLabel", () => {
  it("uses the first name when the display name is real", () => {
    expect(requesterLabel("Hendrik Kaiser")).toBe("Hendrik");
    expect(requesterLabel("Hélène Bouchard")).toBe("Hélène");
  });

  it("uses A Fellow Kiter when the name is missing or blank", () => {
    expect(requesterLabel(null)).toBe(FELLOW_KITER);
    expect(requesterLabel(undefined)).toBe(FELLOW_KITER);
    expect(requesterLabel("")).toBe(FELLOW_KITER);
    expect(requesterLabel("   ")).toBe(FELLOW_KITER);
  });

  it("does not leave a leftover A from A rider or a single letter", () => {
    expect(requesterLabel("A rider")).toBe(FELLOW_KITER);
    expect(requesterLabel("A")).toBe(FELLOW_KITER);
    expect(requesterLabel("A  ")).toBe(FELLOW_KITER);
  });

  it("keeps the full Fellow Kiter phrase instead of first-naming it", () => {
    expect(requesterLabel(FELLOW_KITER)).toBe(FELLOW_KITER);
    expect(requesterLabel(FELLOW_KITER)).not.toBe("A");
  });
});
