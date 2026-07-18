import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { checkBetaSignupRateLimit } from "@/lib/beta-signup-rate-limiter";

// POST /api/beta-signup → capture beta signup email + onboarding answers.
// Conflict strategy: merge. If the email already exists, we update the row with
// any newly-provided fields (non-null only) so a user can re-submit and extend
// their profile without losing previous answers. Returns { ok: true, updated: true }
// on merge, { ok: true } on fresh insert.

const SportSchema = z.enum(["kite", "wing", "windsurf"]);
const SkillSchema = z.enum(["beginner", "intermediate", "advanced"]);
const FrequencySchema = z.enum(["weekly", "monthly", "rarely", "starting"]);
const IataSchema = z.string().regex(/^[A-Z]{3}$/i);

const BetaSignupSchema = z.object({
  email: z.string().email().max(320),
  sport: SportSchema.optional(),
  skill_level: SkillSchema.optional(),
  frequency: FrequencySchema.optional(),
  home_airport: IataSchema.optional(),
  kite_sizes: z.array(z.number().int().min(1).max(30)).max(10).optional(),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const parsed = BetaSignupSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "invalid_payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { email, sport, skill_level, frequency, home_airport, kite_sizes } = parsed.data;
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedAirport = home_airport?.toUpperCase();
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";
  const rate = checkBetaSignupRateLimit(ip, normalizedEmail);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "rate_limited", reason: rate.reason },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds ?? 3600) },
      }
    );
  }

  try {
    const supabase = createServiceClient();

    // Lookup by lower(email) to honour the case-insensitive unique index.
    const { data: existing, error: lookupError } = await supabase
      .from("beta_signups")
      .select("id, sport, skill_level, frequency, home_airport, kite_sizes")
      .ilike("email", normalizedEmail)
      .maybeSingle();

    if (lookupError) {
      console.error("Beta signup lookup failed:", lookupError.message);
      return NextResponse.json({ ok: false, error: "signup_failed" }, { status: 500 });
    }

    if (existing) {
      // Merge: only overwrite columns the caller actually provided.
      const patch: Record<string, unknown> = {};
      if (sport !== undefined) patch.sport = sport;
      if (skill_level !== undefined) patch.skill_level = skill_level;
      if (frequency !== undefined) patch.frequency = frequency;
      if (normalizedAirport !== undefined) patch.home_airport = normalizedAirport;
      if (kite_sizes !== undefined) patch.kite_sizes = kite_sizes;

      if (Object.keys(patch).length > 0) {
        const { error: updateError } = await supabase
          .from("beta_signups")
          .update(patch)
          .eq("id", existing.id);
        if (updateError) {
          console.error("Beta signup update failed:", updateError.message);
          return NextResponse.json({ ok: false, error: "signup_failed" }, { status: 500 });
        }
      }
      return NextResponse.json({ ok: true, updated: true });
    }

    const { error: insertError } = await supabase.from("beta_signups").insert({
      email: normalizedEmail,
      sport: sport ?? null,
      skill_level: skill_level ?? null,
      frequency: frequency ?? null,
      home_airport: normalizedAirport ?? null,
      kite_sizes: kite_sizes ?? null,
    });

    if (insertError) {
      console.error("Beta signup insert failed:", insertError.message);
      return NextResponse.json({ ok: false, error: "signup_failed" }, { status: 500 });
    }

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error("Beta signup crashed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "signup_failed" }, { status: 500 });
  }
}
