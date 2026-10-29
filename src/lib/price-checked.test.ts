import { describe, expect, it } from "vitest";
import { priceAgeLabel } from "./price-checked";

describe("priceAgeLabel", () => {
  it("labels a quote checked within two minutes as just now", () => {
    expect(priceAgeLabel(new Date().toISOString())).toBe("Price checked just now");
  });

  it("returns null when the timestamp is missing or invalid", () => {
    expect(priceAgeLabel(undefined)).toBeNull();
    expect(priceAgeLabel("not-a-date")).toBeNull();
  });
});
