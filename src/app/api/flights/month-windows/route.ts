// GET /api/flights/month-windows?origin=DUB&dest=GOI&month=2026-08&tripLen=7[&maxStops=1]
//
// Month-flex price source: the ≤3 cheapest bookable trip windows in the chosen
// month for a route, with their REAL travel dates, from Travelpayouts' cached
// fares. Free and fast — no Duffel involvement, so a month-flex page load can
// resolve every visible destination at once without touching the live budget.
// Misses (niche routes with no cached fares) return an empty list; the client
// keeps its climatology-anchored fallback window and the card degrades to a
// Skyscanner deep-link.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getMonthWindows } from "@/lib/travelpayouts";
import { convertFlightPrice } from "@/lib/fx-rates";

const QuerySchema = z.object({
  origin: z.string().regex(/^[A-Z]{2,3}$/),
  dest: z.string().regex(/^[A-Z]{2,3}$/),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  tripLen: z.coerce.number().int().min(1).max(30),
  maxStops: z.coerce.number().int().min(0).max(2).optional(),
  currency: z.string().length(3).toUpperCase().default("USD"),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  const sp = request.nextUrl.searchParams;
  const parsed = QuerySchema.safeParse({
    origin: sp.get("origin") ?? "",
    dest: sp.get("dest") ?? "",
    month: sp.get("month") ?? "",
    tripLen: sp.get("tripLen") ?? "",
    maxStops: sp.get("maxStops") ?? undefined,
    currency: sp.get("currency") ?? "USD",
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_params" }, { status: 400 });
  }
  const { origin, dest, month, tripLen, maxStops, currency } = parsed.data;

  // Only current or future months make sense; reject past months so a stale
  // link can't burn an upstream call on unbookable dates.
  const nowMonth = new Date().toISOString().slice(0, 7);
  if (month < nowMonth) {
    return NextResponse.json({ error: "month_in_past" }, { status: 400 });
  }

  try {
    const windows = await getMonthWindows(origin, dest, month, tripLen, maxStops ?? null);
    const pricedWindows = await Promise.all(
      (windows ?? []).map(async (w) => {
        const price = await convertFlightPrice({
          amount: w.value.toFixed(2),
          currency: w.currency,
          amountUsd: w.currency.toUpperCase() === "USD" ? w.value : undefined,
          isRoundTrip: true,
          deepLinkUrl: w.ticketLink,
          flightOfferId: "",
          lastTicketingDate: null,
          outboundStops: w.numConnections,
          returnStops: w.numConnections,
        }, currency);
        return {
          depart: w.departDate,
          returnDate: w.returnDate,
          amount: price.amount,
          amountUsd: w.currency.toUpperCase() === "USD" ? w.value : undefined,
          currency: price.currency,
          numConnections: w.numConnections,
          deepLinkUrl: w.ticketLink,
        };
      }),
    );
    return NextResponse.json(
      { windows: pricedWindows },
      {
        headers: {
          // Fares are cached data the user asked to re-check ~weekly. Empty
          // results stay short so coverage gaps refill as TP's cache turns over.
          "Cache-Control":
            windows && windows.length > 0
              ? "public, max-age=604800, stale-while-revalidate=86400"
              : "public, max-age=3600",
        },
      },
    );
  } catch (error) {
    console.error(
      "[month-windows] error:",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json({ error: "upstream_unavailable" }, { status: 503 });
  }
}
