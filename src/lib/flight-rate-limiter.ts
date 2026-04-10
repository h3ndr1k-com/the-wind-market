// src/lib/flight-rate-limiter.ts
// In-memory sliding-window rate limiter for /api/flights/price.
// Applied INSIDE the route handler (not Next.js middleware) to avoid Vercel Hobby billing.
// Migration path: replace RATE_LIMIT_MAP with @upstash/ratelimit when production traffic warrants it.

const RATE_LIMIT_MAP = new Map<string, { count: number; windowStart: number }>();
const RATE_LIMIT_MAX = 20;        // requests per window
const RATE_LIMIT_WINDOW = 60_000; // 1 minute in milliseconds

/**
 * Sliding-window rate limiter: 20 requests per 60 seconds per IP.
 * On window expiry, the window resets — count starts again from 1.
 * Returns allowed=true if under limit, allowed=false with retryAfter seconds if over.
 */
export function checkRateLimit(ip: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const entry = RATE_LIMIT_MAP.get(ip);

  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW) {
    // New window: reset counter
    RATE_LIMIT_MAP.set(ip, { count: 1, windowStart: now });
    return { allowed: true };
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    const retryAfter = Math.ceil((RATE_LIMIT_WINDOW - (now - entry.windowStart)) / 1000);
    return { allowed: false, retryAfter };
  }

  entry.count++;
  return { allowed: true };
}
