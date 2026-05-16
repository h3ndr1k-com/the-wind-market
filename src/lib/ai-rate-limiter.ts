// Dual-window rate limiter for AI-backed endpoints. Two limits applied
// in series:
//   1. Burst window — 10 requests / 5 minutes. Catches a tab-spamming
//      client before it racks up cost.
//   2. Daily window — 30 requests / 24 hours. Hard cap on cost per IP.
//
// Rough cost math: Sonnet at ~$0.005/call × 30 = ~$0.15/day per IP. At
// 10k unique IPs that's $1500/month worst case. The 5-min burst limit
// keeps a single tab from running through their daily allotment in a
// minute.
//
// Storage is in-memory per Vercel function instance — NOT truly global.
// Cold starts and parallel instances mean a determined attacker could
// effectively get N×limit by hitting different instances, but that's
// acceptable for beta. Migrate to Upstash Redis when warranted.

interface WindowEntry {
  count: number;
  windowStart: number;
}

const BURST_MAP = new Map<string, WindowEntry>();
const DAILY_MAP = new Map<string, WindowEntry>();

const BURST_MAX = 10;
const BURST_WINDOW_MS = 5 * 60 * 1000;     // 5 minutes
const DAILY_MAX = 30;
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;  // 24 hours

// Periodic prune to stop the maps from growing unbounded over weeks.
// 100k entries × ~50 bytes = ~5MB; we prune on every Nth check.
let pruneCounter = 0;
const PRUNE_EVERY = 100;

function pruneIfDue(now: number) {
  pruneCounter++;
  if (pruneCounter < PRUNE_EVERY) return;
  pruneCounter = 0;
  for (const [ip, entry] of BURST_MAP) {
    if (now - entry.windowStart > BURST_WINDOW_MS) BURST_MAP.delete(ip);
  }
  for (const [ip, entry] of DAILY_MAP) {
    if (now - entry.windowStart > DAILY_WINDOW_MS) DAILY_MAP.delete(ip);
  }
}

function checkWindow(
  map: Map<string, WindowEntry>,
  ip: string,
  max: number,
  windowMs: number,
  now: number,
): { allowed: boolean; retryAfter?: number } {
  const entry = map.get(ip);
  if (!entry || now - entry.windowStart > windowMs) {
    map.set(ip, { count: 1, windowStart: now });
    return { allowed: true };
  }
  if (entry.count >= max) {
    const retryAfter = Math.ceil((windowMs - (now - entry.windowStart)) / 1000);
    return { allowed: false, retryAfter };
  }
  entry.count++;
  return { allowed: true };
}

export interface AiRateLimitResult {
  allowed: boolean;
  retryAfter?: number;
  reason?: "burst" | "daily";
  limit?: { max: number; windowSeconds: number };
}

export function checkAiRateLimit(ip: string): AiRateLimitResult {
  const now = Date.now();
  pruneIfDue(now);

  // Daily first — if a user is over their daily cap, no point continuing
  // even if their burst window has reset.
  const daily = checkWindow(DAILY_MAP, ip, DAILY_MAX, DAILY_WINDOW_MS, now);
  if (!daily.allowed) {
    return {
      ...daily,
      reason: "daily",
      limit: { max: DAILY_MAX, windowSeconds: DAILY_WINDOW_MS / 1000 },
    };
  }

  const burst = checkWindow(BURST_MAP, ip, BURST_MAX, BURST_WINDOW_MS, now);
  if (!burst.allowed) {
    // Daily counter was already incremented above; that's fine — we're
    // counting *attempts* against the daily cap, including ones that
    // bounced on burst. Keeps anonymous abuse honest.
    return {
      ...burst,
      reason: "burst",
      limit: { max: BURST_MAX, windowSeconds: BURST_WINDOW_MS / 1000 },
    };
  }

  return { allowed: true };
}
