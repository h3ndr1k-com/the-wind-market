import { describe, expect, it } from "vitest";
import { DOCUMENT_REDIRECTS } from "./canonical-redirects";
import { KITE_SPOTS, KITE_LOCATIONS } from "./spots-data";

describe("canonical document redirects", () => {
  it("sends /signup to the real create-account page", () => {
    expect(DOCUMENT_REDIRECTS).toContainEqual({
      source: "/signup",
      destination: "/welcome",
      permanent: true,
    });
  });

  it("301s legacy /explore to the homepage", () => {
    expect(DOCUMENT_REDIRECTS).toContainEqual({
      source: "/explore",
      destination: "/",
      permanent: true,
    });
  });

  it("301s confirmed misspelled spot slugs to the corrected ids", () => {
    const bySource = Object.fromEntries(
      DOCUMENT_REDIRECTS.map((r) => [r.source, r.destination]),
    );
    expect(bySource["/spots/eliat"]).toBe("/spots/eilat");
    expect(bySource["/spots/mikonos"]).toBe("/spots/mykonos");
    expect(bySource["/spots/grado-pinieta"]).toBe("/spots/grado-pineta");
    expect(bySource["/spots/apani-punta-pene"]).toBe("/spots/punta-penne");
    expect(bySource["/spots/amwaj-yatch-club"]).toBe("/spots/amwaj-yacht-club");
    expect(bySource["/spots/mc-donald-s-beach"]).toBe("/spots/mcdonalds-beach");
    expect(bySource["/spots/colonial-del-sacramento"]).toBe(
      "/spots/colonia-del-sacramento",
    );
    expect(bySource["/locations/alacat-cesme"]).toBe("/locations/alacati");
    expect(bySource["/locations/icarai"]).toBe("/locations/icaraizinho");
  });

  it("ships the corrected spot ids (so the 301 targets 200)", () => {
    const ids = new Set(KITE_SPOTS.map((s) => s.id));
    expect(ids.has("eilat")).toBe(true);
    expect(ids.has("mykonos")).toBe(true);
    expect(ids.has("grado-pineta")).toBe(true);
    expect(ids.has("punta-penne")).toBe(true);
    expect(ids.has("amwaj-yacht-club")).toBe(true);
    expect(ids.has("mcdonalds-beach")).toBe(true);
    expect(ids.has("colonia-del-sacramento")).toBe(true);
    expect(ids.has("eliat")).toBe(false);
    expect(ids.has("mikonos")).toBe(false);
    expect(ids.has("grado-pinieta")).toBe(false);
    expect(ids.has("apani-punta-pene")).toBe(false);
    expect(ids.has("amwaj-yatch-club")).toBe(false);
    expect(ids.has("mc-donald-s-beach")).toBe(false);
    expect(ids.has("colonial-del-sacramento")).toBe(false);
  });

  it("ships the unicode-safe Alaçatı location slug", () => {
    const slugs = new Set(KITE_LOCATIONS.map((l) => l.slug));
    expect(slugs.has("alacati")).toBe(true);
    expect(slugs.has("alacat-cesme")).toBe(false);
    // Pirlanta / Çeşme is a different beach — not merged.
    expect(slugs.has("cesme-alacat")).toBe(true);
  });

  it("ships the Icaraizinho location slug that /locations/icarai redirects to", () => {
    const slugs = new Set(KITE_LOCATIONS.map((l) => l.slug));
    expect(slugs.has("icaraizinho")).toBe(true);
    expect(slugs.has("icarai")).toBe(false);
  });
});
