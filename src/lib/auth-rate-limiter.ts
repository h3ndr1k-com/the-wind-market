import { createHash } from "node:crypto";
import { consumeRateLimit } from "@/lib/durable-rate-limit";

/** Shared limits; no raw email address is stored in the limiter table. */
export async function checkAuthRateLimit(identity: string, email?: string) {
  const requireDurable = !!process.env.NEXT_PUBLIC_SUPABASE_URL;
  const keys = [{ key: `auth:client:${identity}`, limit: 8 }];
  if (email) keys.push({ key: `auth:email:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`, limit: 5 });
  for (const { key, limit } of keys) {
    const result = await consumeRateLimit(key, limit, 900000, { requireDurable });
    if (!result.allowed) return { allowed: false, retryAfter: result.retryAfterSec, unavailable: result.backend === "unavailable" };
  }
  return { allowed: true };
}
