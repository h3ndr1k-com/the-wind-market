import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "@/lib/spots-data";
import WATER_TEMPS from "@/lib/spot-water-temps.generated.json";
import {
  COLD_WATER_C,
  VERY_COLD_WATER_C,
  coldWaterBadge,
  coldWaterLevel,
  waterTempC,
} from "@/lib/water-temp";

const temps = WATER_TEMPS as Record<string, number[]>;

describe("cold water level", () => {
  it.each([
    [null, null],
    [20, null],
    [15, null],
    [14.9, "cold"],
    [10, "cold"],
    [9.9, "very-cold"],
    [-1.8, "very-cold"],
  ])("%s °C → %s", (t, level) => {
    expect(coldWaterLevel(t)).toBe(level);
  });
});

describe("generated water temperatures", () => {
  const ids = new Set(KITE_SPOTS.map((s) => s.id));

  it("only covers live spots, with 12 plausible monthly values", () => {
    for (const [id, months] of Object.entries(temps)) {
      expect(ids.has(id), id).toBe(true);
      expect(months).toHaveLength(12);
      for (const t of months) {
        expect(t).toBeGreaterThanOrEqual(-2);
        expect(t).toBeLessThanOrEqual(35);
      }
    }
  });

  it("covers most spots", () => {
    expect(Object.keys(temps).length / ids.size).toBeGreaterThan(0.9);
  });

  it("matches known seasons", () => {
    expect(waterTempC("sylt", 0)!).toBeLessThan(10);
    expect(waterTempC("sylt", 7)!).toBeGreaterThan(15);
    expect(waterTempC("cabarete", 0)!).toBeGreaterThan(24);
  });

  // Every spot without a water temperature is listed here with its reason, so
  // a coastal spot can't lose its badge silently. Coordinate errors are
  // spots whose stored lat/lon is inland; fix the coordinates (which also
  // fixes their wind numbers), rebuild, and remove them from this list.
  const NO_WATER_TEMP: Record<string, "lake or river" | "fjord or bay not in OISST" | "coordinates inland (fix)"> = {
    "bassin-de-chambly-qc": "lake or river",
    "hood-river-event-site": "lake or river",
    "iles-de-boucherville-qc": "lake or river",
    "isla-de-ometepe": "lake or river",
    "kapchagay-kazakhstan": "lake or river",
    "kariba-zimbabwe": "lake or river",
    "kettle-falls-wa": "lake or river",
    "kootenay-lake-bc": "lake or river",
    "labege-lac": "lake or river",
    "lake-garda-italy": "lake or river",
    "lake-langano-ethiopia": "lake or river",
    "lake-of-two-mountains-qc": "lake or river",
    "livingstone-zambia": "lake or river",
    "malcesine-garda": "lake or river",
    "metabetchouan-lac-croix": "lake or river",
    "parc-national-oka": "lake or river",
    "plage-des-cantons": "lake or river",
    "queenstown-nz": "lake or river",
    "sainte-anne-des-plaines": "lake or river",
    "sherbrooke-qc": "lake or river",
    "sherman-island-ca": "lake or river",
    "silvaplana-swiss": "lake or river",
    "st-timothy-beach-qc": "lake or river",
    "venise-en-quebec": "lake or river",
    "la-baie-saguenay": "fjord or bay not in OISST",
    "canada-kitimat": "fjord or bay not in OISST",
    "aceh": "coordinates inland (fix)",
    "brisbane-brighton-kitebeach": "coordinates inland (fix)",
    "canoa-ecuador": "coordinates inland (fix)",
    "playa-copa-chile": "coordinates inland (fix)",
    "south-of-oslo": "coordinates inland (fix)",
  };

  it("lists every spot without a water temperature, with a reason", () => {
    const missing = KITE_SPOTS.map((s) => s.id).filter((id) => !(id in temps)).sort();
    expect(missing).toEqual(Object.keys(NO_WATER_TEMP).sort());
  });

  it("gives lakes no temperature and no badge", () => {
    expect(waterTempC("silvaplana-swiss", 6)).toBeNull();
    expect(coldWaterBadge("silvaplana-swiss", 0)).toBeNull();
  });

  it("labels a cold-water spot", () => {
    expect(coldWaterBadge("sylt", 0)).toMatchObject({ level: "very-cold", label: "Very cold water · 4°C" });
    expect(coldWaterBadge("cabarete", 0)).toBeNull();
  });
});

describe("decided thresholds (Hendrik, 11 Dec 2026)", () => {
  it("is cold below 15 °C and very cold below 10 °C", () => {
    expect(COLD_WATER_C).toBe(15);
    expect(VERY_COLD_WATER_C).toBe(10);
  });

  it("follows a Baltic spot through the seasons", () => {
    // Fehmarn, Baltic Sea: ~3 °C in January, ~11 °C in May, ~18 °C in August.
    expect(coldWaterBadge("fehmarn", 0)).toMatchObject({ level: "very-cold" });
    expect(coldWaterBadge("fehmarn", 4)).toMatchObject({ level: "cold", label: expect.stringMatching(/^Cold water · \d+°C$/) });
    expect(coldWaterBadge("fehmarn", 7)).toBeNull();
  });

  // Badge only: the ranking code must not read water temperatures.
  it.each(["scoring.ts", "deal-sort.ts", "trending-rank.ts", "spots-list-page.ts"])(
    "ranking module %s does not use water temperature",
    (file) => {
      const src = readFileSync(path.join(__dirname, file), "utf8");
      expect(src).not.toMatch(/water-temp|spot-water-temps/);
    },
  );
});
