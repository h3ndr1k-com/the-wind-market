import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const limit = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    from: () => ({
      select: () => ({
        limit,
        eq: () => ({
          order: () => ({
            limit: vi.fn(),
          }),
          gte: () => ({
            limit: vi.fn(),
          }),
        }),
        order: () => ({
          limit: vi.fn(),
        }),
        gte: () => ({
          limit: vi.fn(),
        }),
      }),
    }),
  })),
}));

import { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { GET } from "./route";

describe("GET /api/community/riders", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    limit.mockReset();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
  });

  it("returns 503 auth_unconfigured when Supabase env is missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const res = await GET(new NextRequest("http://localhost/api/community/riders"));
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ error: "auth_unconfigured" });
    expect(limit).not.toHaveBeenCalled();
  });

  it("compact=1 skips review/trip fan-in and returns identity-only riders", async () => {
    limit.mockResolvedValue({
      data: [
        {
          user_id: "11111111-1111-4111-8111-111111111111",
          display_name: "Ada",
          avatar_url: null,
          skill_level: "intermediate",
          home_base: "Tarifa",
          bio: "Wind",
        },
      ],
      error: null,
    });

    const res = await GET(
      new NextRequest("http://localhost/api/community/riders?compact=1"),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      userId: "11111111-1111-4111-8111-111111111111",
      displayName: "Ada",
      reviewCount: 0,
      upcomingTripCount: 0,
      recentSpotIds: [],
    });
    // Compact path: one profiles.limit call only (no parallel activity scans).
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it("compact=1 ignores the visitor's auth cookies and is CDN-cacheable", async () => {
    limit.mockResolvedValue({ data: [], error: null });
    const req = new NextRequest("http://localhost/api/community/riders?compact=1", {
      headers: { cookie: "sb-ref-auth-token=secret" },
    });
    const res = await GET(req);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=60");
    const calls = vi.mocked(createServerClient).mock.calls;
    const opts = calls[calls.length - 1][2] as { cookies: { getAll: () => unknown[] } };
    expect(opts.cookies.getAll()).toEqual([]);
  });
});
