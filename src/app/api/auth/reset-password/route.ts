import { trustedClientIdentity } from "@/lib/client-identity";
import { z } from "zod";
import { isSupabaseConfigured, authUnconfiguredResponse } from "@/lib/supabase/configured";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { checkAuthRateLimit } from "@/lib/auth-rate-limiter";

// POST { email } → { ok: true } — always returns ok to avoid leaking which
// emails have accounts. Triggers Supabase's password-reset email which sends
// a magic link back to /auth/update-password with the session in the URL hash.
export async function POST(request: NextRequest) {
  const parsed = z.object({ email: z.string().trim().email().max(320) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_params" }, { status: 400 });
  const { email } = parsed.data;
  if (!email) return NextResponse.json({ error: "missing_params" }, { status: 400 });

  // Throttle reset-email spam per IP and per target email. A 429 here leaks
  // nothing about account existence (it reflects the submitter's own rate).
  const ip = trustedClientIdentity(request).key;
  const rate = await checkAuthRateLimit(ip, email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: rate.unavailable ? "auth_unavailable" : "rate_limited" },
      { status: rate.unavailable ? 503 : 429, headers: { "Retry-After": String(rate.retryAfter ?? 900) } },
    );
  }

  if (!isSupabaseConfigured()) return authUnconfiguredResponse();

  const origin = new URL(request.url).origin;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll() {},
      },
    },
  );

  // Fire-and-forget — never surface "user not found" because that leaks
  // which emails belong to accounts. The UI says "If an account exists…".
  await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${origin}/auth/update-password`,
  });

  return NextResponse.json({ ok: true });
}
