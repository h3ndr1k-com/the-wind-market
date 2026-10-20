import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const getUser = vi.fn();
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser } }) }));
import { proxy } from "./proxy";
describe("account availability", () => {
  beforeEach(() => { vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", ""); vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", ""); getUser.mockReset(); });
  afterEach(() => vi.unstubAllEnvs());
  it("serves public pages and presents a clear unavailable account response", async () => {
    expect((await proxy(new NextRequest("https://example.test/spots"))).status).toBe(200);
    const response = await proxy(new NextRequest("https://example.test/profile"));
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("Account features are temporarily unavailable");
    expect((await proxy(new NextRequest("https://example.test/api/profile/load"))).status).toBe(503);
    expect(getUser).not.toHaveBeenCalled();
  });
  it("does not throw when auth lookup fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test"); vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    getUser.mockRejectedValue(new Error("offline"));
    const response = await proxy(new NextRequest("https://example.test/profile"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/login?from=");
    const api = await proxy(new NextRequest("https://example.test/api/profile/load"));
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: "not_authenticated" });
  });
});
