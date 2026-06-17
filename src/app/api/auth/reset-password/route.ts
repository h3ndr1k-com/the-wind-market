import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { checkAuthRateLimit } from "@/lib/auth-rate-limiter";

// POST { email } → { ok: true } — always returns ok to avoid leaking which
// emails have accounts. Triggers Supabase's password-reset email which sends
// a magic link back to /auth/update-password with the session in the URL hash.
export async function POST(request: NextRequest) {
  const { email } = (await request.json()) as { email?: string };
  if (!email) return NextResponse.json({ error: "missing_params" }, { status: 400 });

  // Throttle reset-email spam per IP and per target email. A 429 here leaks
  // nothing about account existence (it reflects the submitter's own rate).
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";
  const rate = checkAuthRateLimit(ip, email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter ?? 900) } },
    );
  }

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
