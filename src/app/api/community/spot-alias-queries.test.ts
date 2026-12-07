import { describe, expect, it, vi } from "vitest";

// Reviews and trips keep the spot id they were written with. After a merge,
// the surviving spot's page must still list rows stored under retired ids,
// and new rows are written under the current id.

const calls: Array<[string, unknown]> = [];
function chain(): unknown {
  const handler: ProxyHandler<object> = {
    get(_t, prop: string) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
      }
      return (...args: unknown[]) => {
        calls.push([prop, args]);
        return proxy;
      };
    },
  };
  const proxy: object = new Proxy({}, handler);
  return proxy;
}

vi.mock("@/lib/supabase/configured", () => ({
  isSupabaseConfigured: () => true,
  authUnconfiguredResponse: () => new Response(null, { status: 503 }),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    from: (table: string) => {
      calls.push(["from", [table]]);
      return chain();
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
  }),
}));

import { NextRequest } from "next/server";
import { GET as getReviews } from "@/app/api/community/reviews/route";
import { GET as getTrips } from "@/app/api/community/trips/route";

function spotFilter() {
  const hit = calls.find(([op, args]) => (op === "in" || op === "eq") && (args as unknown[])[0] === "spot_id");
  return hit;
}

describe("spot reviews and trips across merged ids", () => {
  it.each([
    ["reviews", getReviews],
    ["trips", getTrips],
  ])("%s for a merged spot match every retired id", async (_name, GET) => {
    calls.length = 0;
    const res = await GET(new NextRequest("http://localhost/api/x?spotId=sylt"));
    expect(res.status).toBe(200);
    const [op, args] = spotFilter()!;
    expect(op).toBe("in");
    expect((args as [string, string[]])[1].sort()).toEqual(["sylt", "sylt-germany"]);
  });

  it("an old id in the query resolves the same way", async () => {
    calls.length = 0;
    await getReviews(new NextRequest("http://localhost/api/x?spotId=sylt-germany"));
    expect((spotFilter()![1] as [string, string[]])[1][0]).toBe("sylt");
  });
});

describe("one review per user and spot across merged ids", () => {
  it("refuses a second review when the first is stored under a retired id", async () => {
    const { POST } = await import("@/app/api/community/reviews/route");
    const ssr = await import("@supabase/ssr");
    const inserts: unknown[] = [];
    vi.spyOn(ssr, "createServerClient").mockReturnValue({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
      from: () => {
        const filters: Array<[string, unknown]> = [];
        const q: Record<string, unknown> = {};
        for (const op of ["select", "eq", "limit", "single", "order"]) {
          q[op] = (...a: unknown[]) => {
            filters.push([op, a]);
            return q;
          };
        }
        q.in = (col: string, ids: string[]) => {
          filters.push(["in", [col, ids]]);
          return q;
        };
        q.insert = (row: unknown) => {
          inserts.push(row);
          return q;
        };
        q.then = (resolve: (v: unknown) => void) => {
          const inFilter = filters.find(([op]) => op === "in")?.[1] as [string, string[]] | undefined;
          const hit = inFilter?.[1].includes("sylt-germany");
          resolve({ data: hit ? [{ id: "old-review" }] : [], error: null });
        };
        return q;
      },
    } as never);
    const res = await POST(
      new NextRequest("http://localhost/api/community/reviews", {
        method: "POST",
        body: JSON.stringify({
          spot_id: "sylt",
          rating: 5,
          visit_date: "2026-08-01",
          title: "Great",
          body: "Windy and flat, great session all afternoon.",
        }),
      }),
    );
    expect(res.status).toBe(409);
    expect(inserts).toEqual([]);
  });
});
