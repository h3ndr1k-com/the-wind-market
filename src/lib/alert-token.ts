// src/lib/alert-token.ts
// SERVER-ONLY. Stateless per-email bearer token for the trusted-email alerts
// flow (no login required in beta).
//
//   token = HMAC_SHA256(ALERTS_TOKEN_SECRET, normalizedEmail)
//
// Gating list/delete on a valid token closes the IDOR where anyone could
// enumerate or deactivate another email's alerts: the token can't be computed
// without the server secret. Migration path: when real auth lands, gate on
// supabase.auth.getUser() instead and retire this.

import { createHmac, timingSafeEqual } from "node:crypto";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function secret(): string {
  const s = process.env.ALERTS_TOKEN_SECRET;
  if (!s) throw new Error("ALERTS_TOKEN_SECRET is not set");
  return s;
}

export function createAlertToken(email: string): string {
  return createHmac("sha256", secret())
    .update(normalizeEmail(email))
    .digest("hex");
}

// Constant-time compare. Fails closed (returns false) on a missing secret,
// malformed token, or any mismatch — never throws into the route handler.
export function verifyAlertToken(
  email: string,
  token: string | null | undefined,
): boolean {
  if (!token) return false;
  try {
    const expected = createAlertToken(email);
    if (token.length !== expected.length) return false;
    return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}
