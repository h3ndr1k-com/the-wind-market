// Trusted client identity for cost/security rate limits.
//
// Do NOT key off the raw `X-Forwarded-For` header: any client can set it.
// On Vercel, `x-vercel-forwarded-for` / `x-real-ip` are platform-injected.
// Prefer an authenticated user id when the caller already established one.

export interface ClientIdentity {
  /** Stable limiter key. Never a raw spoofable XFF chain. */
  key: string;
  /** True when the key came from a platform or session signal we trust. */
  trusted: boolean;
}

function firstHop(value: string | null): string | null {
  if (!value) return null;
  const hop = value.split(",")[0]?.trim();
  return hop || null;
}

export function trustedClientIdentity(
  request: Request,
  userId?: string | null,
): ClientIdentity {
  if (userId && userId.trim()) {
    return { key: `user:${userId.trim()}`, trusted: true };
  }

  if (process.env.VERCEL !== "1") return { key: "untrusted", trusted: false };

  const vercelFwd = firstHop(request.headers.get("x-vercel-forwarded-for"));
  if (vercelFwd) return { key: `ip:${vercelFwd}`, trusted: true };

  const realIp = firstHop(request.headers.get("x-real-ip"));
  if (realIp) return { key: `ip:${realIp}`, trusted: true };

  // Untrusted callers share a bucket so spoofing X-Forwarded-For cannot
  // mint unlimited identities. A global budget still applies on top.
  return { key: "untrusted", trusted: false };
}
