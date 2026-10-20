import { createHash } from "node:crypto";
import { consumeRateLimit } from "@/lib/durable-rate-limit";

/**
 * Throttle sign-in / sign-up / reset-password.
 *
 * Prefer the shared durable bucket when Supabase is healthy, but never fail
 * closed on auth: login is not a paid-provider spend path. When the RPC is
 * missing, times out, or the DB is down, fall back to in-memory limits so
 * users can still reach GoTrue (pre-#144 behavior).
 */
export async function checkAuthRateLimit(identity: string, email?: string) {
  const keys = [{ key: `auth:client:${identity}`, limit: 8 }];
  if (email) {
    keys.push({
      key: `auth:email:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`,
      limit: 5,
    });
  }
  for (const { key, limit } of keys) {
    const result = await consumeRateLimit(key, limit, 900_000, {
      requireDurable: false,
    });
    if (!result.allowed) {
      return { allowed: false, retryAfter: result.retryAfterSec };
    }
  }
  return { allowed: true };
}
