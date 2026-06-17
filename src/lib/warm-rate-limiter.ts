// src/lib/warm-rate-limiter.ts
// In-memory sliding-window rate limiter for POST /api/flights/warm-origin.
// That endpoint is public and each call can trigger up to 20 live Duffel
// price lookups — so an attacker POSTing many distinct origins could burn the
// flight-API quota. The 23h "already warm" DB check only stops *repeat* warms
// of the SAME origin; this caps how many DISTINCT origins a single IP can warm.
//
// Applied INSIDE the route handler (not middleware) to avoid Vercel Hobby
// billing. Migration path: swap for @upstash/ratelimit + Redis when production
// traffic warrants durable, cross-instance limits — this endpoint spends money,
// so durability matters more here than for read-only endpoints.

const WARM_LIMIT_MAP = new Map<string, { count: number; windowStart: number }>();
// Real users hit this at most a couple of times per session (one warm per cold
// origin, deduped client-side). 3/hour covers legitimate origin changes with
// headroom; beyond that is almost certainly abuse.
const WARM_LIMIT_MAX = 3;
const WARM_LIMIT_WINDOW = 60 * 60 * 1000; // 1 hour in milliseconds

export function checkWarmRateLimit(ip: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const entry = WARM_LIMIT_MAP.get(ip);

  if (!entry || now - entry.windowStart > WARM_LIMIT_WINDOW) {
    WARM_LIMIT_MAP.set(ip, { count: 1, windowStart: now });
    return { allowed: true };
  }

  if (entry.count >= WARM_LIMIT_MAX) {
    const retryAfter = Math.ceil((WARM_LIMIT_WINDOW - (now - entry.windowStart)) / 1000);
    return { allowed: false, retryAfter };
  }

  entry.count++;
  return { allowed: true };
}
