import { describe, it, expect, beforeAll } from "vitest";

beforeAll(() => {
  process.env.ALERTS_TOKEN_SECRET = "test-secret-do-not-use-in-prod";
});

describe("alert-token", () => {
  it("verifies a token it created", async () => {
    const { createAlertToken, verifyAlertToken } = await import("./alert-token");
    const token = createAlertToken("rider@example.com");
    expect(verifyAlertToken("rider@example.com", token)).toBe(true);
  });

  it("is case- and whitespace-insensitive on the email", async () => {
    const { createAlertToken, verifyAlertToken } = await import("./alert-token");
    const token = createAlertToken("rider@example.com");
    expect(verifyAlertToken("  RIDER@Example.com ", token)).toBe(true);
  });

  it("rejects a tampered or wrong-email token", async () => {
    const { createAlertToken, verifyAlertToken } = await import("./alert-token");
    const token = createAlertToken("rider@example.com");
    expect(verifyAlertToken("rider@example.com", token.slice(0, -1) + "0")).toBe(false);
    expect(verifyAlertToken("other@example.com", token)).toBe(false);
  });

  it("rejects empty/malformed tokens without throwing", async () => {
    const { verifyAlertToken } = await import("./alert-token");
    expect(verifyAlertToken("rider@example.com", "")).toBe(false);
    expect(verifyAlertToken("rider@example.com", null)).toBe(false);
    expect(verifyAlertToken("rider@example.com", "deadbeef")).toBe(false);
  });
});
