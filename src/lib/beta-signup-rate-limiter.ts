// Lightweight abuse protection for the unauthenticated beta-signup endpoint.
// In-memory buckets are intentionally a first line of defence only: they reset
// on serverless cold starts and do not coordinate across instances. Move these
// counters to a shared store if signup volume makes strict global limits useful.

interface Bucket {
  count: number;
  windowStart: number;
}

interface RateLimiterOptions {
  perIpLimit?: number;
  perEmailLimit?: number;
  windowMs?: number;
  now?: () => number;
}

export interface BetaSignupRateLimitResult {
  allowed: boolean;
  reason?: "ip" | "email";
  retryAfterSeconds?: number;
}

export function createBetaSignupRateLimiter(options: RateLimiterOptions = {}) {
  const perIpLimit = options.perIpLimit ?? 10;
  const perEmailLimit = options.perEmailLimit ?? 3;
  const windowMs = options.windowMs ?? 60 * 60 * 1000;
  const now = options.now ?? Date.now;
  const ipBuckets = new Map<string, Bucket>();
  const emailBuckets = new Map<string, Bucket>();

  function activeBucket(map: Map<string, Bucket>, key: string, time: number) {
    const bucket = map.get(key);
    if (!bucket || time - bucket.windowStart >= windowMs) {
      return undefined;
    }
    return bucket;
  }

  function retryAfter(bucket: Bucket, time: number): number {
    return Math.max(1, Math.ceil((bucket.windowStart + windowMs - time) / 1000));
  }

  return (ip: string, email: string): BetaSignupRateLimitResult => {
    const time = now();
    const normalizedEmail = email.trim().toLowerCase();
    const ipBucket = ip === "unknown" ? undefined : activeBucket(ipBuckets, ip, time);
    const emailBucket = activeBucket(emailBuckets, normalizedEmail, time);

    if (ipBucket && ipBucket.count >= perIpLimit) {
      return { allowed: false, reason: "ip", retryAfterSeconds: retryAfter(ipBucket, time) };
    }
    if (emailBucket && emailBucket.count >= perEmailLimit) {
      return {
        allowed: false,
        reason: "email",
        retryAfterSeconds: retryAfter(emailBucket, time),
      };
    }

    if (ip !== "unknown") {
      ipBuckets.set(ip, ipBucket
        ? { ...ipBucket, count: ipBucket.count + 1 }
        : { count: 1, windowStart: time });
    }
    emailBuckets.set(normalizedEmail, emailBucket
      ? { ...emailBucket, count: emailBucket.count + 1 }
      : { count: 1, windowStart: time });
    return { allowed: true };
  };
}

export const checkBetaSignupRateLimit = createBetaSignupRateLimiter();
