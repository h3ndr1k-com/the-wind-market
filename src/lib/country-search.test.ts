import { describe, expect, it } from "vitest";
import { countryMatchesQuery, normalizeSearchText } from "@/lib/country-search";

describe("normalizeSearchText", () => {
  it("strips diacritics and case", () => {
    expect(normalizeSearchText("  Curaçao ")).toBe("curacao");
  });
});

describe("countryMatchesQuery", () => {
  it("finds the catalog's Saint Martin spot for Sint Maarten spellings", () => {
    for (const q of ["Sint Maarten", "st maarten", "St. Maarten", "SXM", "maarten"]) {
      expect(countryMatchesQuery("Saint Martin", q)).toBe(true);
    }
  });

  it("matches Curaçao with or without the cedilla", () => {
    expect(countryMatchesQuery("Curacao", "Curaçao")).toBe(true);
    expect(countryMatchesQuery("Curacao", "curacao")).toBe(true);
  });

  it("keeps plain substring matching and rejects unrelated text", () => {
    expect(countryMatchesQuery("Antigua and Barbuda", "antigua")).toBe(true);
    expect(countryMatchesQuery("Saint Martin", "aruba")).toBe(false);
    expect(countryMatchesQuery("Saint Martin", "   ")).toBe(false);
  });
});
