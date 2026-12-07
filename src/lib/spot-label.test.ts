import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "@/lib/spots-data";
import { countryRepeatsName, spotPlaceLabel } from "./spot-label";
import { spotCountLabel } from "./spot-count";

describe("spotPlaceLabel", () => {
  it("drops a country that only repeats the name", () => {
    expect(spotPlaceLabel("Curacao", "Curacao")).toBe("Curacao");
    expect(spotPlaceLabel("Curaçao", "Curacao")).toBe("Curaçao");
    expect(spotPlaceLabel("Fiji", "Fiji", " — ")).toBe("Fiji");
  });
  it("keeps the country otherwise", () => {
    expect(spotPlaceLabel("Le Morne", "Mauritius")).toBe("Le Morne, Mauritius");
    expect(spotPlaceLabel("Le Morne", "Mauritius", " — ")).toBe("Le Morne — Mauritius");
    expect(countryRepeatsName("Curacao Sint Michiel", "Curacao")).toBe(false);
  });
});

describe("spotCountLabel", () => {
  it("rounds down to 50 and never overstates the catalog", () => {
    expect(spotCountLabel(736)).toBe("700+");
    expect(spotCountLabel(750)).toBe("750+");
    const n = Number(spotCountLabel().replace("+", ""));
    expect(n).toBeLessThanOrEqual(KITE_SPOTS.length);
    expect(KITE_SPOTS.length - n).toBeLessThan(50);
  });
});

describe("catalog overrides", () => {
  it("every name override is applied to spots-data.ts", () => {
    const file = path.join(process.cwd(), "data/kitespots/catalog-overrides.json");
    const { names } = JSON.parse(readFileSync(file, "utf8")) as { names: Record<string, string> };
    for (const [id, name] of Object.entries(names)) {
      expect(KITE_SPOTS.find((s) => s.id === id)?.name, id).toBe(name);
    }
  });
  it("no known misspellings remain", () => {
    const names = KITE_SPOTS.map((s) => s.name);
    expect(names).not.toContain("Nordemey");
    expect(names.some((n) => /Brandenburg/.test(n))).toBe(false);
  });
});
