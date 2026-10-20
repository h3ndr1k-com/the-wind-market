import { NextResponse } from "next/server";
import { trustedClientIdentity } from "@/lib/client-identity";
import { consumeRateLimit } from "@/lib/durable-rate-limit";

/** Request-level protection shared by all public paid-provider entry points. */
export async function guardProviderRequest(request: Request, provider: "flights" | "ai") {
  const paid = provider === "ai" ? !!process.env.ANTHROPIC_API_KEY
    : !!(process.env.DUFFEL_ACCESS_TOKEN || process.env.TRAVELPAYOUTS_TOKEN);
  const identity = trustedClientIdentity(request);
  const rate = await consumeRateLimit(`provider:${provider}:client:${identity.key}`,
    provider === "ai" ? 10 : 120, provider === "ai" ? 300000 : 60000,
    { requireDurable: paid });
  if (!rate.allowed) return denied(rate);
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
