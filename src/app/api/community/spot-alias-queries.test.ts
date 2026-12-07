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
