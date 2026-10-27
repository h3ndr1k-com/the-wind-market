import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "./spots-data";
import { getSpotImage } from "./spot-images";
import generated from "./spot-images.generated.json";

const PLACEHOLDER =
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1600&h=900&fit=crop&crop=center";

describe("spot hero images", () => {
  it("remote Commons URLs are keyed by a live catalog spot id", () => {
    const ids = new Set(KITE_SPOTS.map((s) => s.id));
    for (const [id, entry] of Object.entries(generated)) {
      if (!String(entry.url).startsWith("https://upload.wikimedia.org/")) continue;
      expect(ids.has(id), id).toBe(true);
    }
  });

  it("remote Wikimedia heroes stay on the Commons upload CDN", () => {
    for (const [id, entry] of Object.entries(generated)) {
      if (entry.source !== "wikimedia") continue;
      if (!String(entry.url).startsWith("http")) continue;
      expect(entry.url, id).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    }
  });

  it("resolves a generated hero by spot id instead of the Unsplash placeholder", () => {
    const [id, entry] = Object.entries(generated)[0]!;
    expect(id).toBeTruthy();
    expect(getSpotImage(id)).toBe(entry.url);
    expect(getSpotImage(id)).not.toBe(PLACEHOLDER);
  });

  it("falls back to the Unsplash placeholder for unknown ids", () => {
    expect(getSpotImage("not-a-real-spot")).toBe(PLACEHOLDER);
    expect(getSpotImage(null)).toBe(PLACEHOLDER);
  });

  it("uses the curated Kalpitiya Lagoon hero", () => {
    expect(getSpotImage("kalpitiya-lagoon")).toBe("/images/spots/kalpitiya-lagoon.jpg");
  });

  it("never resolves Apeldalsviken to the TBC / children Wikimedia archive URL", () => {
    const tbc =
      "https://upload.wikimedia.org/wikipedia/commons/3/3e/MR2_1126_TBC_sjuka_barn_badar_i_Lilla_Apelviken.jpg";
    expect(generated["sweden-apeldalsviken"]?.url ?? null).not.toBe(tbc);
    expect(JSON.stringify(generated["sweden-apeldalsviken"] ?? null)).not.toMatch(/TBC_sjuka|TBC sjuka/i);
    expect(getSpotImage("sweden-apeldalsviken")).toBe(PLACEHOLDER);
    expect(getSpotImage("sweden-apeldalsviken")).not.toBe(tbc);
  });

  it("forces the Aceh kite-camp watermark cover to the Unsplash placeholder", () => {
    expect(getSpotImage("aceh")).toBe(PLACEHOLDER);
  });
});
