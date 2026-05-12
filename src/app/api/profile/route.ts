import { NextResponse } from "next/server";
import { z } from "zod";

const BodySchema = z.object({
  email: z.string().email(),
  sport: z.enum(["kite", "wing", "windsurf"]).optional(),
  homeAirport: z.string().regex(/^[A-Z]{3}$/).optional(),
});

const RESEND_API = "https://api.resend.com";

async function pushToResendAudience(email: string) {
  const apiKey = process.env.RESEND_API_KEY;
  const audienceId = process.env.RESEND_AUDIENCE_ID;
  if (!apiKey || !audienceId) {
    return { skipped: true as const, reason: "RESEND_API_KEY or RESEND_AUDIENCE_ID unset" };
  }
  try {
    const res = await fetch(`${RESEND_API}/audiences/${audienceId}/contacts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ email, unsubscribed: false }),
    });
    if (!res.ok && res.status !== 409) {
      const text = await res.text().catch(() => "");
      return { ok: false as const, status: res.status, body: text };
    }
    return { ok: true as const };
  } catch (err) {
    return { ok: false as const, error: err instanceof Error ? err.message : "unknown" };
  }
}

export async function POST(req: Request) {
  let parsed;
  try {
    parsed = BodySchema.safeParse(await req.json());
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const result = await pushToResendAudience(parsed.data.email);
  return NextResponse.json({ accepted: true, resend: result }, { status: 200 });
}
