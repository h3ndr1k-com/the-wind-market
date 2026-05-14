import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAlert, listAlertsForEmail } from "@/lib/alerts";
import { checkAlertRateLimit } from "@/lib/alerts-rate-limiter";

// POST /api/alerts  → create an alert
// GET  /api/alerts?email=foo@bar.com → list active alerts for that email

const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const IataSchema = z.string().regex(/^[A-Z]{2,3}$/i);

const CreateAlertSchema = z
  .object({
    email: z.string().email().max(320),
    spotId: z.string().min(1).max(100),
    origin: IataSchema,
    destination: IataSchema,
    departEarliest: DateSchema,
    departLatest: DateSchema,
    priceThresholdUsd: z.number().positive().nullable(),
    minWindValueStars: z.number().min(0).max(5).nullable(),
  })
  .refine(
    (d) => d.priceThresholdUsd != null || d.minWindValueStars != null,
    { message: "At least one trigger (price or wind stars) must be set" }
  )
  .refine((d) => d.departLatest >= d.departEarliest, {
    message: "departLatest must be on or after departEarliest",
  });

export async function POST(request: NextRequest): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = CreateAlertSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";
  const rate = checkAlertRateLimit(ip, parsed.data.email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", reason: rate.reason },
      { status: 429, headers: { "Retry-After": "86400" } }
    );
  }

  try {
    const alert = await createAlert(parsed.data);
    return NextResponse.json({ alert }, { status: 201 });
  } catch (err) {
    console.error("Create alert failed:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "create_failed" },
      { status: 500 }
    );
  }
}

const ListQuerySchema = z.object({
  email: z.string().email().max(320),
});

export async function GET(request: NextRequest): Promise<NextResponse> {
  const url = new URL(request.url);
  const parsed = ListQuerySchema.safeParse(
    Object.fromEntries(url.searchParams.entries())
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_query", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const alerts = await listAlertsForEmail(parsed.data.email);
    return NextResponse.json({ alerts });
  } catch (err) {
    console.error("List alerts failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "list_failed" }, { status: 500 });
  }
}
