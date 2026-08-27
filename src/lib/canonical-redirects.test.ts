import { describe, expect, it } from "vitest";
import { DOCUMENT_REDIRECTS } from "./canonical-redirects";
import { KITE_SPOTS } from "./spots-data";

describe("canonical document redirects", () => {
  it("sends /signup to the real create-account page", () => {
    expect(DOCUMENT_REDIRECTS).toContainEqual({
      source: "/signup",
      destination: "/welcome",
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
  });

  it("ships the corrected spot ids (so the 301 targets 200)", () => {
    const ids = new Set(KITE_SPOTS.map((s) => s.id));
    expect(ids.has("eilat")).toBe(true);
    expect(ids.has("mykonos")).toBe(true);
    expect(ids.has("grado-pineta")).toBe(true);
    expect(ids.has("punta-penne")).toBe(true);
    expect(ids.has("eliat")).toBe(false);
    expect(ids.has("mikonos")).toBe(false);
    expect(ids.has("grado-pinieta")).toBe(false);
    expect(ids.has("apani-punta-pene")).toBe(false);
  });
});
