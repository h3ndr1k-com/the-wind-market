// Durable sliding-window limiter. Prefers a shared Postgres bucket (migration
// 018) so Vercel instances cannot each grant a full quota. Falls back to
// in-memory when Supabase is not configured (local/CI, no paid APIs).
//
// When a durable backend is required (paid-provider paths) and the RPC fails,
// callers should fail closed for live/paid work rather than allowing unbounded
// Duffel/Travelpayouts spend.

import { createServiceClient } from "@/lib/supabase/server";

export type RateLimitBackend = "durable" | "memory" | "unavailable";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSec: number;
  backend: RateLimitBackend;
}

interface MemoryWindow {
  count: number;
  windowStart: number;
}

const MEMORY = new Map<string, MemoryWindow>();

export function __resetMemoryRateLimits(): void {
  MEMORY.clear();
}

function memoryConsume(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  const entry = MEMORY.get(key);
  if (!entry || now - entry.windowStart >= windowMs) {
    MEMORY.set(key, { count: 1, windowStart: now });
    return { allowed: true, count: 1, retryAfterSec: Math.ceil(windowMs / 1000), backend: "memory" };
  }
  entry.count += 1;
  const retryAfterSec = Math.max(
    1,
    Math.ceil((windowMs - (now - entry.windowStart)) / 1000),
  );
  return {
    allowed: entry.count <= limit,
    count: entry.count,
    retryAfterSec,
    backend: "memory",
  };
}

function supabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
}

/**
 * Atomically consume one unit from `key`. `limit` is the max hits per window
 * (the current hit is counted). `requireDurable` forces a closed result when
 * the shared store is missing or errors — use this on paid-provider paths.
 */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  options?: { requireDurable?: boolean },
): Promise<RateLimitResult> {
  const requireDurable = options?.requireDurable === true;
  if (!supabaseConfigured()) {
    if (requireDurable) {
      return { allowed: false, count: 0, retryAfterSec: 60, backend: "unavailable" };
    }
    return memoryConsume(key, limit, windowMs);
  }

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc("consume_rate_limit", {
      p_key: key,
      p_limit: limit,
      p_window_ms: windowMs,
    }).abortSignal(AbortSignal.timeout(3000));
    if (error || data == null) {
      if (requireDurable) {
        return { allowed: false, count: 0, retryAfterSec: 60, backend: "unavailable" };
      }
      return memoryConsume(key, limit, windowMs);
    }
    const row = data as {
      allowed?: boolean;
      count?: number;
      retryAfterSec?: number;
    };
    return {
      allowed: row.allowed === true,
      count: typeof row.count === "number" ? row.count : 0,
      retryAfterSec:
        typeof row.retryAfterSec === "number" && row.retryAfterSec > 0
          ? row.retryAfterSec
          : 60,
      backend: "durable",
    };
  } catch {
    if (requireDurable) {
      return { allowed: false, count: 0, retryAfterSec: 60, backend: "unavailable" };
    }
    return memoryConsume(key, limit, windowMs);
  }
}
