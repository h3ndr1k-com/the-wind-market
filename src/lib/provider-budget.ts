import { NextResponse } from "next/server";
import { trustedClientIdentity } from "@/lib/client-identity";
import { consumeRateLimit } from "@/lib/durable-rate-limit";
import { isPaidAiProvider } from "@/lib/ai-provider";

// Per-client flight ceilings. The global outbound budget below is shared by
// every visitor (5000 calls/day), so the per-minute burst limit alone let one
// client spend the whole day's budget in under an hour.
/** Burst limit: one deals search fans out to many cards / month windows. */
export const FLIGHTS_PER_MINUTE = 120;
/** Requests per client per day that may reach a paid provider. */
export const FLIGHTS_PER_DAY = 1500;
/** live=1 skips every cache, so each request is a guaranteed provider spend. */
export const FLIGHTS_LIVE_PER_MINUTE = 20;

/**
 * Request-level protection shared by all public paid-provider entry points.
 * `live` marks a cache-bypassing request (Check flight) and adds a tighter
 * per-minute ceiling on top of the shared ones.
 */
export async function guardProviderRequest(
  request: Request,
  provider: "flights" | "ai",
  options: { live?: boolean } = {},
) {
  const paid =
    provider === "ai"
      ? isPaidAiProvider()
      : !!(process.env.DUFFEL_ACCESS_TOKEN || process.env.TRAVELPAYOUTS_TOKEN);
  const identity = trustedClientIdentity(request);
  const rate = await consumeRateLimit(`provider:${provider}:client:${identity.key}`,
    provider === "ai" ? 10 : FLIGHTS_PER_MINUTE, provider === "ai" ? 300000 : 60000,
    { requireDurable: paid });
  if (!rate.allowed) return denied(rate);
  // Untrusted callers (no platform IP) share one bucket; per-client ceilings
  // there would let one caller lock everyone out, so only the burst limit and
  // the global outbound budget apply to them.
  if (provider === "flights" && identity.trusted) {
    if (options.live) {
      const live = await consumeRateLimit(`provider:flights:live:${identity.key}`,
        FLIGHTS_LIVE_PER_MINUTE, 60000, { requireDurable: paid });
      if (!live.allowed) return denied(live);
    }
    const daily = await consumeRateLimit(`provider:flights:daily:${identity.key}`,
      FLIGHTS_PER_DAY, 86400000, { requireDurable: paid });
    if (!daily.allowed) return denied(daily);
  }
  if (provider === "ai") {
    const daily = await consumeRateLimit(`provider:ai:daily:${identity.key}`, 30, 86400000,
      { requireDurable: paid });
    if (!daily.allowed) return denied(daily);
  }
  return null;
}

function denied(rate: { backend: string; retryAfterSec: number }) {
  return NextResponse.json({ error: rate.backend === "unavailable" ? "provider_budget_unavailable" : "rate_limited" }, {
    status: rate.backend === "unavailable" ? 503 : 429,
    headers: { "Retry-After": String(rate.retryAfterSec), "Cache-Control": "no-store" },
  });
}

/** Charge at the outbound call so fan-out, retries, cron and every route share a ceiling. */
export async function consumeProviderCall(provider: "duffel" | "travelpayouts" | "ai") {
  const perMinute = provider === "ai" ? 60 : 300;
  const perDay = provider === "ai" ? 1000 : 5000;
  for (const [window, limit, ms] of [["minute", perMinute, 60000], ["day", perDay, 86400000]] as const) {
    const result = await consumeRateLimit(`provider:${provider}:global:${window}`, limit, ms,
      { requireDurable: true });
    if (!result.allowed) return false;
  }
  return true;
}
