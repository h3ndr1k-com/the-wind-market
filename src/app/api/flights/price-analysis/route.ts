// src/app/api/flights/price-analysis/route.ts
// GET /api/flights/price-analysis
// Returns historical price quartiles for a route+date via Amadeus.
// Feeds the "Usually $X · Now $Y" deal badges on DealCard.
//
// Gracefully returns 200 with { quartiles: null } when:
//   - Amadeus credentials are not configured (dev/staging without keys)
//   - Amadeus has no history for the requested route (niche destinations)
// This lets the UI treat "no data" as "just show the live price" without
// error handling branches.

import { NextResponse } from "next/server";
import { z } from "zod";
import { fetchPriceAnalysis } from "@/lib/amadeus";
import { checkRateLimit } from "@/lib/flight-rate-limiter";

// Next.js route cache: 24h. Historical quartiles change on a monthly scale.
export const revalidate = 86400;

const QuerySchema = z.object({
  origin: z.string().regex(/^[A-Z]{2,3}$/),
  destination: z.string().regex(/^[A-Z]{2,3}$/),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency: z.string().length(3).toUpperCase().default("EUR"),
});

export async function GET(request: Request): Promise<NextResponse> {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";

  const url = new URL(request.url);
  const parsed = QuerySchema.safeParse(
    Object.fromEntries(url.searchParams.entries())
  );

  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const rateCheck = checkRateLimit("price-analysis:" + ip);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfter: rateCheck.retryAfter },
      {
        status: 429,
        headers: { "Retry-After": String(rateCheck.retryAfter ?? 60) },
      }
    );
  }

  try {
    const quartiles = await fetchPriceAnalysis(
      parsed.data.origin,
      parsed.data.destination,
      parsed.data.departureDate,
      parsed.data.currency
    );
    return NextResponse.json({ quartiles });
  } catch (err) {
    console.error(
      "Price analysis fetch failed:",
      err instanceof Error ? err.message : "unknown"
    );
    // Don't 500 — fall back to "no comparison available" UI.
    return NextResponse.json({ quartiles: null });
  }
}
