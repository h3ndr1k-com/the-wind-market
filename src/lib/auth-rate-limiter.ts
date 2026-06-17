// src/lib/auth-rate-limiter.ts
// In-memory sliding-window limiter for the auth endpoints (signin / signup /
// reset-password), which otherwise have no app-level throttle. Caps both
// per-IP (password spraying, account-creation abuse) and per-email (single-
// account brute force, reset-email spam).
//
// Applied INSIDE the route handlers to avoid Vercel Hobby billing. In-memory
// so it resets on cold start and doesn't span instances — good enough to blunt
// casual abuse for beta; migrate to @upstash/ratelimit + Redis for production.

interface Window {
  count: number;
  windowStart: number;
}

const IP_MAP = new Map<string, Window>();
const EMAIL_MAP = new Map<string, Window>();

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const IP_MAX = 8; // attempts per IP per window (NAT headroom over a single user)
const EMAIL_MAX = 5; // attempts per email per window

function hit(map: Map<string, Window>, key: string, max: number): { ok: boolean; retryAfter?: number } {
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || now - entry.windowStart > WINDOW_MS) {
    map.set(key, { count: 1, windowStart: now });
    return { ok: true };
  }
  if (entry.count >= max) {
    return { ok: false, retryAfter: Math.ceil((WINDOW_MS - (now - entry.windowStart)) / 1000) };
  }
  entry.count++;
  return { ok: true };
}

export function checkAuthRateLimit(
  ip: string,
  email?: string,
): { allowed: boolean; retryAfter?: number; reason?: string } {
  const byIp = hit(IP_MAP, ip, IP_MAX);
  if (!byIp.ok) return { allowed: false, retryAfter: byIp.retryAfter, reason: "ip" };

  if (email) {
    const byEmail = hit(EMAIL_MAP, email.trim().toLowerCase(), EMAIL_MAX);
    if (!byEmail.ok) return { allowed: false, retryAfter: byEmail.retryAfter, reason: "email" };
  }

  return { allowed: true };
}
