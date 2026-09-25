// src/lib/message-rate-limiter.ts
// In-memory sliding-window limiter for the messaging endpoints — the first
// community write surface with a spam vector (open text to another user).
// Keyed on user.id (all callers are authenticated). Same trade-offs as
// auth-rate-limiter: resets on cold start, per-instance only; good enough to
// blunt casual abuse for beta, migrate to @upstash/ratelimit for production.

interface Window {
  count: number;
  windowStart: number;
}

const MESSAGE_MAP = new Map<string, Window>();
const CONVO_MAP = new Map<string, Window>();
const NOTIFY_MAP = new Map<string, number>();

const WINDOW_MS = 60 * 1000;
const MESSAGE_MAX = 30; // messages per user per minute
const CONVO_MAX = 10;   // new-conversation requests per user per minute
export const MESSAGE_REQUEST_NOTIFY_COOLDOWN_MS = 60 * 1000;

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

export function checkMessageRateLimit(userId: string): { allowed: boolean; retryAfter?: number } {
  const res = hit(MESSAGE_MAP, userId, MESSAGE_MAX);
  return { allowed: res.ok, retryAfter: res.retryAfter };
}

export function checkConvoCreateRateLimit(userId: string): { allowed: boolean; retryAfter?: number } {
  const res = hit(CONVO_MAP, userId, CONVO_MAX);
  return { allowed: res.ok, retryAfter: res.retryAfter };
}

/** One message-request email per conversation per minute (pending retries). */
export function checkMessageRequestNotifyRateLimit(
  conversationId: string,
): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const last = NOTIFY_MAP.get(conversationId);
  if (last != null && now - last < MESSAGE_REQUEST_NOTIFY_COOLDOWN_MS) {
    return {
      allowed: false,
      retryAfter: Math.ceil((MESSAGE_REQUEST_NOTIFY_COOLDOWN_MS - (now - last)) / 1000),
    };
  }
  NOTIFY_MAP.set(conversationId, now);
  return { allowed: true };
}
