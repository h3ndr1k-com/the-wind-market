// Per-IP and per-email rate limit for POST /api/alerts. Replaces the heavier
// magic-link auth track for beta — cheap defense against scripted spam under
// random/known emails. In-memory; per Vercel function instance.
//
// Limits (chosen for "real user" headroom + bot-deterrent):
//   - 5 alert-creates per IP per 24h  — catches scripted enumeration
//   - 10 alert-creates per email per 24h — catches script + email-spray attacks
//
// Replace with @upstash/ratelimit + Redis when the app gets serious traffic so
// limits survive cold starts and span instances.

const PER_IP_LIMIT = 5;
const PER_EMAIL_LIMIT = 10;
const WINDOW_MS = 24 * 60 * 60 * 1000;

interface Bucket {
  count: number;
  windowStart: number;
}

const IP_BUCKETS = new Map<string, Bucket>();
const EMAIL_BUCKETS = new Map<string, Bucket>();

function check(map: Map<string, Bucket>, key: string, limit: number): boolean {
  const now = Date.now();
  const bucket = map.get(key);
  if (!bucket || now - bucket.windowStart > WINDOW_MS) {
    map.set(key, { count: 1, windowStart: now });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count++;
  return true;
}

export function checkAlertRateLimit(ip: string, email: string): {
  allowed: boolean;
  reason?: "ip" | "email";
} {
  if (!check(IP_BUCKETS, ip, PER_IP_LIMIT)) return { allowed: false, reason: "ip" };
  if (!check(EMAIL_BUCKETS, email.toLowerCase(), PER_EMAIL_LIMIT))
    return { allowed: false, reason: "email" };
  return { allowed: true };
}
