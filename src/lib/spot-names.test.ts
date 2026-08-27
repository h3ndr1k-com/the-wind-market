import { describe, expect, it } from "vitest";
import { KITE_SPOTS, KITE_LOCATIONS } from "./spots-data";

describe("spot display names", () => {
  it("corrects confirmed typos from the 27 Aug 2026 production audit", () => {
    const byId = Object.fromEntries(KITE_SPOTS.map((s) => [s.id, s.name]));
    expect(byId["amwaj-yacht-club"]).toBe("Amwaj (Yacht Club)");
    expect(byId["mcdonalds-beach"]).toBe("McDonald's Beach");
    expect(byId["colonia-del-sacramento"]).toBe("Colonia del Sacramento");
    expect(byId["alacati"]).toBe("Alaçatı");
    expect(byId["punta-penne"]).toBe("Punta Penne");
    expect(byId["eilat"]).toBe("Eilat");
    expect(byId["eilat-naval-center"]).toBe("Eilat Naval Center");
    expect(byId["mykonos"]).toBe("Mykonos");
    expect(byId["grado-pineta"]).toBe("Grado Pineta");
    expect(byId["st-francois"]).toBe("Saint-François");
    expect(byId["fishermens-bay"]).toBe("Fishermen's Bay");
  });

  it("does not ship the known misspellings as display names", () => {
    const names = [
      ...KITE_SPOTS.map((s) => s.name),
      ...KITE_SPOTS.map((s) => s.closestCity ?? ""),
      ...KITE_LOCATIONS.map((l) => l.name),
    ].join("\n");
    expect(names).not.toMatch(/Yatch/);
    expect(names).not.toMatch(/Mc Donald/);
    expect(names).not.toMatch(/Colonial del Sacramento/);
    expect(names).not.toMatch(/Alaca\u0163/);
    expect(names).not.toMatch(/Punta Pene/);
    expect(names).not.toMatch(/Mikonos/);
    expect(names).not.toMatch(/Fishermens Bay/);
    expect(names).not.toMatch(/St-Francois/);
    expect(names).not.toMatch(/Naval center/);
  });
});
