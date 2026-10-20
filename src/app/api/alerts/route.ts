import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAlert, listAlertsForUser } from "@/lib/alerts";
import { requireAlertOwner } from "@/lib/alert-owner";
import { consumeRateLimit } from "@/lib/durable-rate-limit";
import { getSpotBySlug } from "@/lib/spots-db";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const DateSchema = z.iso.date();
const CreateAlertSchema = z.object({
  spotId: z.string().min(1).max(100),
  origin: z.string().regex(/^[A-Z]{3}$/),
  destination: z.string().regex(/^[A-Z]{3}$/),
  departDate: DateSchema,
  returnDate: DateSchema,
  priceThresholdUsd: z.number().positive().nullable(),
  minWindValueStars: z.number().min(0).max(5).nullable(),
}).strict().refine(d => d.priceThresholdUsd != null || d.minWindValueStars != null,
  "At least one trigger must be set").refine(d => d.returnDate >= d.departDate,
  "Return date must be on or after departure");

export async function POST(request: NextRequest) {
  const auth = await requireAlertOwner();
  if (auth.response) return auth.response;
  const parsed = CreateAlertSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !await getSpotBySlug(parsed.data.spotId)) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  const rate = await consumeRateLimit(`alerts:user:${auth.owner.id}`, 10, 86400000,
    { requireDurable: true });
  if (!rate.allowed) return NextResponse.json({ error: "rate_limited" }, {
    status: rate.backend === "unavailable" ? 503 : 429,
    headers: { "Retry-After": String(rate.retryAfterSec) },
  });
  try {
    const alert = await createAlert(parsed.data, auth.owner);
    return NextResponse.json({ alert }, { status: 201, headers });
  } catch {
    return NextResponse.json({ error: "create_failed" }, { status: 503, headers });
  }
}

export async function GET() {
  const auth = await requireAlertOwner();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json({ alerts: await listAlertsForUser(auth.owner.id) }, { headers });
  } catch {
    return NextResponse.json({ error: "list_failed" }, { status: 503, headers });
  }
}
