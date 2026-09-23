import { describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const upsert = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: { getUser },
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: () => ({
      upsert: (...args: unknown[]) => {
        upsert(...args);
        return {
          select: () => ({
            single: async () => ({ data: upsert.mock.calls[0]?.[0], error: null }),
          }),
        };
      },
    }),
    storage: {
      from: () => ({
        upload: async () => ({ error: null }),
        getPublicUrl: () => ({ data: { publicUrl: "https://cdn.example/a.jpg" } }),
      }),
    },
  })),
}));

import { NextRequest } from "next/server";
import { POST } from "@/app/api/profile/save/route";

function saveReq(body: unknown) {
  return new NextRequest("http://localhost/api/profile/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/profile/save", () => {
  it("drops forged identity and unknown columns from the upsert", async () => {
    getUser.mockResolvedValue({
      data: { user: { id: "user-1", email: "real@example.com" } },
      error: null,
    });

    const res = await POST(
      saveReq({
        user_id: "attacker",
        email: "spoof@evil.test",
        is_admin: true,
        role: "service",
        home_airport: "AMS",
      }),
    );
    expect(res.status).toBe(200);
    const row = upsert.mock.calls[0][0] as Record<string, unknown>;
    expect(row.user_id).toBe("user-1");
    expect(row.email).toBe("real@example.com");
    expect(row.home_airport).toBe("AMS");
    expect(row).not.toHaveProperty("is_admin");
    expect(row).not.toHaveProperty("role");
  });
});
