import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

// POST { email } → { ok: true } — always returns ok to avoid leaking which
// emails have accounts. Triggers Supabase's password-reset email which sends
// a magic link back to /auth/update-password with the session in the URL hash.
export async function POST(request: NextRequest) {
  const { email } = (await request.json()) as { email?: string };
  if (!email) return NextResponse.json({ error: "missing_params" }, { status: 400 });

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
