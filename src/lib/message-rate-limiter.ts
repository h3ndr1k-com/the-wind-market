// Messaging write limits. Prefer the shared Postgres bucket via
// consumeRateLimit so multiple instances share state; fall back to memory
// when Supabase is unset (local/dev), matching auth-rate-limiter.

import { consumeRateLimit } from "@/lib/durable-rate-limit";

const WINDOW_MS = 60 * 1000;
const MESSAGE_MAX = 30; // messages per user per minute
const CONVO_MAX = 10; // new-conversation requests per user per minute
export const MESSAGE_REQUEST_NOTIFY_COOLDOWN_MS = 60 * 1000;

const NOTIFY_MAP = new Map<string, number>();

export async function checkMessageRateLimit(
  userId: string,
): Promise<{ allowed: boolean; retryAfter?: number }> {
  const result = await consumeRateLimit(`msg:user:${userId}`, MESSAGE_MAX, WINDOW_MS, {
    requireDurable: false,
  });
  return {
    allowed: result.allowed,
    retryAfter: result.allowed ? undefined : result.retryAfterSec,
  };
}

export async function checkConvoCreateRateLimit(
  userId: string,
): Promise<{ allowed: boolean; retryAfter?: number }> {
  const result = await consumeRateLimit(`msg:convo:${userId}`, CONVO_MAX, WINDOW_MS, {
    requireDurable: false,
  });
  return {
    allowed: result.allowed,
    retryAfter: result.allowed ? undefined : result.retryAfterSec,
  };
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
