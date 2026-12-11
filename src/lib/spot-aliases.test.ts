import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "@/lib/spots-data";
import { DOCUMENT_REDIRECTS } from "@/lib/canonical-redirects";
import { getSpotById, getSpotBySlug, getSpotsByIds } from "@/lib/spots-db";
import {
  SPOT_ID_ALIASES,
  resolveSpotId,
  spotAliasRedirectPath,
  spotAliasRedirects,
} from "./spot-aliases";

const ids = new Set(KITE_SPOTS.map((s) => s.id));

describe("SPOT_ID_ALIASES", () => {
  it("every alias points at a live spot and no live spot is aliased", () => {
    for (const [from, to] of Object.entries(SPOT_ID_ALIASES)) {
      expect(ids.has(resolveSpotId(from)), `${from} → ${to}`).toBe(true);
      expect(ids.has(from), `${from} is still in the catalog`).toBe(false);
    }
  });

  it("has no cycles", () => {
    for (const from of Object.keys(SPOT_ID_ALIASES)) {
      expect(SPOT_ID_ALIASES[resolveSpotId(from)]).toBeUndefined();
    }
  });

  it("covers every id rename in catalog-overrides.json", () => {
    const file = path.join(process.cwd(), "data/kitespots/catalog-overrides.json");
    const { idRenames = {} } = JSON.parse(readFileSync(file, "utf8")) as {
      idRenames?: Record<string, string>;
    };
    for (const [from, to] of Object.entries(idRenames)) {
      expect(resolveSpotId(from)).toBe(to);
    }
  });
});

describe("resolver", () => {
  it("old ids stored in user data still find the spot", async () => {
    expect(getSpotById("punta-tiburon-columbia")?.id).toBe("punta-tiburon-colombia");
    expect((await getSpotBySlug("punta-tiburon-columbia"))?.id).toBe("punta-tiburon-colombia");
    expect(getSpotsByIds(["punta-tiburon-columbia", "dakhla-lagoon-morocco"]).map((s) => s.id)).toEqual([
      "punta-tiburon-colombia",
      "dakhla-lagoon-morocco",
    ]);
  });

  it("current and unknown ids are unchanged", () => {
    expect(getSpotById("dakhla-lagoon-morocco")?.id).toBe("dakhla-lagoon-morocco");
    expect(getSpotById("no-such-spot")).toBeUndefined();
    expect(getSpotById(undefined)).toBeUndefined();
  });
});

describe("redirects", () => {
  it("each alias has a permanent /spots redirect to the current slug", () => {
    for (const r of spotAliasRedirects()) {
      expect(DOCUMENT_REDIRECTS).toContainEqual(r);
      expect(r.permanent).toBe(true);
    }
    expect(DOCUMENT_REDIRECTS).toContainEqual({
      source: "/spots/punta-tiburon-columbia",
      destination: "/spots/punta-tiburon-colombia",
      permanent: true,
    });
  });
});

describe("duplicate merges", () => {
  const file = path.join(process.cwd(), "data/kitespots/catalog-overrides.json");
  const { merges = [] } = JSON.parse(readFileSync(file, "utf8")) as {
    merges?: Array<{ keep: string; drop: string[]; bodyFrom?: string }>;
  };

  it("every dropped duplicate is gone from the catalog and redirects to its keeper", () => {
    expect(merges.length).toBe(43);
    for (const m of merges) {
      expect(ids.has(m.keep), m.keep).toBe(true);
      for (const d of m.drop) {
        expect(ids.has(d), `${d} still in catalog`).toBe(false);
        expect(resolveSpotId(d), d).toBe(m.keep);
        expect(DOCUMENT_REDIRECTS).toContainEqual({
          source: `/spots/${d}`,
          destination: `/spots/${m.keep}`,
          permanent: true,
        });
      }
    }
  });

  it("every alias comes from a rename, a merge or a removal (no stray aliases)", () => {
    const { idRenames = {}, removals = [] } = JSON.parse(readFileSync(file, "utf8")) as {
      idRenames?: Record<string, string>;
      removals?: Array<{ id: string }>;
    };
    const expected = new Set([
      ...Object.keys(idRenames),
      ...merges.flatMap((m) => m.drop),
      ...removals.map((r) => r.id),
    ]);
    expect(new Set(Object.keys(SPOT_ID_ALIASES))).toEqual(expected);
  });

  it("keepers with known-bad duplicate coordinates kept their own data", () => {
    expect(getSpotById("atlantis")?.lat).toBeCloseTo(12.04, 2);
    expect(getSpotById("langebaan")?.lat).toBeCloseTo(-33.097, 2); // Cape Town lagoon, not Limpopo
    expect(getSpotById("le-morne")?.id).toBe("le-morne-mauritius");
  });
});

describe("removals", () => {
  const file = path.join(process.cwd(), "data/kitespots/catalog-overrides.json");
  const { removals = [] } = JSON.parse(readFileSync(file, "utf8")) as {
    removals?: Array<{ id: string; redirectTo: string; reason: string }>;
  };

  it("every removed entry is gone and its URL redirects to a live spot", () => {
    expect(removals.map((r) => r.id).sort()).toEqual(["canoa-ecuador", "dominica-mero"]);
    for (const r of removals) {
      expect(r.reason.length, r.id).toBeGreaterThan(0);
      expect(ids.has(r.id), `${r.id} still in catalog`).toBe(false);
      expect(ids.has(r.redirectTo), r.redirectTo).toBe(true);
      expect(resolveSpotId(r.id)).toBe(r.redirectTo);
      expect(DOCUMENT_REDIRECTS).toContainEqual({
        source: `/spots/${r.id}`,
        destination: `/spots/${r.redirectTo}`,
        permanent: true,
      });
    }
  });

  it("redirect targets kept their own position", () => {
    expect(getSpotById("dominica")?.lat).toBeCloseTo(15.309, 2);
    expect(getSpotById("santa-marianita")?.country).toBe("Ecuador");
  });
});

describe("coordinate and field fixes", () => {
  it("moved spots sit at their sourced positions", () => {
    expect(getSpotById("aceh")?.lon).toBeCloseTo(95.2454, 3); // Lhoknga, west coast
    expect(getSpotById("brisbane-brighton-kitebeach")?.lon).toBeCloseTo(153.065, 3);
    expect(getSpotById("south-of-oslo")?.name).toBe("Larkollen");
    expect(getSpotById("bahia-inglesa")?.lat).toBeCloseTo(-27.1037, 3);
    expect(getSpotById("playa-copa-chile")?.id).toBe("bahia-inglesa");
  });

  it("Kingfisher is in Pagudpud, not Boracay", () => {
    const k = getSpotById("kingfisher");
    expect(k?.closestCity).toBe("Pagudpud");
    expect(k?.nearestAirport).toBe("LAO");
    expect(k?.destinationId).toBe("lao");
    expect(k?.transfer).toBeUndefined();
  });
});

describe("spotAliasRedirectPath (proxy fallback)", () => {
  it("handles encoded non-ASCII slugs and ignores live or nested paths", () => {
    expect(spotAliasRedirectPath("/spots/ala%C3%A7ati-turkey")).toBe("/spots/alacati");
    expect(spotAliasRedirectPath("/spots/nordemey/")).toBe("/spots/norderney");
    expect(spotAliasRedirectPath("/spots/alacati")).toBeNull();
    expect(spotAliasRedirectPath("/spots")).toBeNull();
    expect(spotAliasRedirectPath("/spots/%E0%A4%A")).toBeNull();
    expect(spotAliasRedirectPath("/locations/nordemey")).toBeNull();
  });
});

describe("spotIdsFor", () => {
  it("returns the current id and every retired id that points to it", async () => {
    const { spotIdsFor } = await import("./spot-aliases");
    expect(spotIdsFor("mui-ne-bay").sort()).toEqual(["mui-ne-bay", "mui-ne-beach", "muine-vietnam"].sort());
    expect(spotIdsFor("muine-vietnam")[0]).toBe("mui-ne-bay");
    expect(spotIdsFor("norderney")).toEqual(["norderney", "nordemey"]);
    expect(spotIdsFor("adicora")).toEqual(["adicora"]);
  });
});

describe("isSameSpot", () => {
  it("matches a favourite stored under a retired id", async () => {
    const { isSameSpot } = await import("./spot-aliases");
    expect(isSameSpot("sylt-germany", "sylt")).toBe(true);
    expect(isSameSpot("sylt", "sylt")).toBe(true);
    expect(isSameSpot("cabarete", "sylt")).toBe(false);
    expect(isSameSpot(undefined, "sylt")).toBe(false);
  });
});
