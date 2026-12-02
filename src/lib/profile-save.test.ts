import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedAvatarUrl, sanitizeProfileSaveBody } from "./profile-save";

const user = { id: "11111111-1111-1111-1111-111111111111", email: "real@example.com" };
const SUPABASE = "https://proj.supabase.co";

describe("sanitizeProfileSaveBody", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allowlists editable fields and keeps identity server-owned", () => {
    const result = sanitizeProfileSaveBody(
      {
        user_id: "forged-user",
        email: "attacker@evil.test",
        is_admin: true,
        role: "service",
        created_at: "2000-01-01T00:00:00Z",
        updated_at: "2000-01-01T00:00:00Z",
        home_airport: "dub",
        display_name: "Hendrik",
        unknown_column: "nope",
      },
      user,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.row.user_id).toBe(user.id);
    expect(result.row.email).toBe(user.email);
    expect(result.row.home_airport).toBe("DUB");
    expect(result.row.display_name).toBe("Hendrik");
    expect(result.row).not.toHaveProperty("is_admin");
    expect(result.row).not.toHaveProperty("role");
    expect(result.row).not.toHaveProperty("created_at");
    expect(result.row).not.toHaveProperty("unknown_column");
  });

  it("rejects oversized nested payloads", () => {
    const huge = { note: "x".repeat(20_000) };
    const result = sanitizeProfileSaveBody({ notifications: huge }, user);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("invalid_notifications");
  });

  it("accepts avatar_url only from the project avatars bucket", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
    const okUrl = `${SUPABASE}/storage/v1/object/public/avatars/${user.id}/avatar.jpg`;
    const allowed = sanitizeProfileSaveBody({ avatar_url: okUrl }, user);
    expect(allowed.ok).toBe(true);
    if (!allowed.ok) return;
    expect(allowed.row.avatar_url).toBe(okUrl);

    const rejected = sanitizeProfileSaveBody(
      { avatar_url: "https://attacker.tld/pixel.png" },
      user,
    );
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.error).toBe("invalid_avatar_url");
  });

  it("clears avatar_url when null or empty", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
    const cleared = sanitizeProfileSaveBody({ avatar_url: "" }, user);
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(cleared.row.avatar_url).toBeNull();
  });
});

describe("isAllowedAvatarUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requires the supabase avatars public path", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
    expect(isAllowedAvatarUrl(`${SUPABASE}/storage/v1/object/public/avatars/u/a.jpg`)).toBe(true);
    expect(isAllowedAvatarUrl(`${SUPABASE}/storage/v1/object/public/other/u.jpg`)).toBe(false);
    expect(isAllowedAvatarUrl("https://evil.test/x.jpg")).toBe(false);
    expect(isAllowedAvatarUrl("data:image/jpeg;base64,aaa")).toBe(false);
  });
});
