import { describe, expect, it } from "vitest";
import { spotsListIndexing } from "@/lib/spots-list-page";
import robots from "@/app/robots";

describe("/spots indexing", () => {
  it("indexes the plain list with a /spots canonical", () => {
    expect(spotsListIndexing({})).toEqual({ alternates: { canonical: "/spots" } });
  });

  it("keeps the canonical for params that don't change the list", () => {
    expect(spotsListIndexing({ utm_source: "x" })).toEqual({ alternates: { canonical: "/spots" } });
    expect(spotsListIndexing({ country: "", month: " " })).toEqual({ alternates: { canonical: "/spots" } });
  });

  it.each([
    [{ country: "Chile", month: "10" }],
    [{ month: "0" }],
    [{ q: "tarifa" }],
    [{ country: "Saudi Arabia" }],
  ])("noindexes a filtered list %o, with no canonical", (flat) => {
    const meta = spotsListIndexing(flat);
    expect(meta.robots).toEqual({ index: false, follow: true });
    expect(meta.alternates).toBeUndefined();
  });
});

describe("robots.txt", () => {
  it("does not block /login, so Google can see its noindex", () => {
    const rules = robots().rules;
    const list = (Array.isArray(rules) ? rules : [rules]).flatMap((r) =>
      Array.isArray(r.disallow) ? r.disallow : r.disallow ? [r.disallow] : [],
    );
    for (const path of ["/login", "/wind", "/flights"]) expect(list).not.toContain(path);
    expect(list).not.toContain("/spots");
    expect(list).toContain("/api/");
  });
});
