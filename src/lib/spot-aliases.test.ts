import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { KITE_SPOTS } from "@/lib/spots-data";
import { DOCUMENT_REDIRECTS } from "@/lib/canonical-redirects";
import { getSpotById, getSpotBySlug, getSpotsByIds } from "@/lib/spots-db";
import {
  PENDING_DUPLICATE_MERGES,
  SPOT_ID_ALIASES,
  resolveSpotId,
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

describe("PENDING_DUPLICATE_MERGES", () => {
  it("lists only live spots, each once, and none is active yet", () => {
    const seen = new Set<string>();
    for (const group of PENDING_DUPLICATE_MERGES) {
      expect(group.length).toBeGreaterThanOrEqual(2);
      for (const id of group) {
        expect(ids.has(id), id).toBe(true);
        expect(seen.has(id), `${id} listed twice`).toBe(false);
        expect(SPOT_ID_ALIASES[id], `${id} already aliased`).toBeUndefined();
        seen.add(id);
      }
    }
    expect(PENDING_DUPLICATE_MERGES.reduce((n, g) => n + g.length - 1, 0)).toBe(41);
  });
});
