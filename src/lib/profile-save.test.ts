import { describe, expect, it } from "vitest";
import { sanitizeProfileSaveBody } from "./profile-save";

const user = { id: "11111111-1111-1111-1111-111111111111", email: "real@example.com" };

describe("sanitizeProfileSaveBody", () => {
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
});
