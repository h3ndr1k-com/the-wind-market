import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const getUser = vi.fn();
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createSessionClient: async () => ({ auth: { getUser }, rpc }) }));
import { requireAlertOwner } from "./alert-owner";

describe("alert ownership", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
    getUser.mockReset(); rpc.mockReset(); rpc.mockResolvedValue({ error: null });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("does not claim anything for an anonymous caller", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await requireAlertOwner()).response?.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("does not trust an unconfirmed address or an invalid session", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "a", email: "a@example.test" } }, error: null });
    expect((await requireAlertOwner()).response?.status).toBe(403);
    getUser.mockResolvedValue({ data: { user: { id: "a", email: "a@example.test", email_confirmed_at: "now" } }, error: { message: "expired" } });
    expect((await requireAlertOwner()).response?.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("claims using the session, never a caller-supplied identity", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "a", email: "a@example.test", email_confirmed_at: "now" } }, error: null });
    expect((await requireAlertOwner()).owner).toEqual({ id: "a", email: "a@example.test" });
    expect(rpc).toHaveBeenCalledWith("claim_legacy_alerts");
  });
  it("fails closed if the migration or backend is unavailable", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "a", email: "a@example.test", email_confirmed_at: "now" } }, error: null });
    rpc.mockResolvedValue({ error: { message: "missing function" } });
    expect((await requireAlertOwner()).response?.status).toBe(503);
    getUser.mockRejectedValue(new Error("offline"));
    expect((await requireAlertOwner()).response?.status).toBe(503);
  });
});
