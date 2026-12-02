import { trustedClientIdentity } from "@/lib/client-identity";
import { z } from "zod";
import { isSupabaseConfigured, authUnconfiguredResponse } from "@/lib/supabase/configured";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { checkAuthRateLimit } from "@/lib/auth-rate-limiter";

// POST { email, password } → { ok: true, access_token, refresh_token } + Set-Cookie.
//
// Returns 401 on invalid credentials. Same dual-write pattern as verify-otp
// and signup: the response carries both HTTP auth cookies (for middleware)
// and the access/refresh tokens (for the browser client's setSession call).
export async function POST(request: NextRequest) {
  const parsed = z.object({ email: z.string().trim().email().max(320), password: z.string().min(1).max(1024) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_params" }, { status: 400 });
  const { email, password } = parsed.data;
  if (!email || !password) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }

  const ip = trustedClientIdentity(request).key;
  const rate = await checkAuthRateLimit(ip, email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfter ?? 900) } },
    );
  }

  if (!isSupabaseConfigured()) return authUnconfiguredResponse();

  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach((c) => pendingCookies.push(c));
        },
      },
    },
  );

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  const noStore = {
    "Cache-Control": "private, no-store, must-revalidate",
    Vary: "Cookie",
  } as const;

  if (error || !data.session) {
    return NextResponse.json(
      { error: "Invalid email or password." },
      { status: 401, headers: noStore },
    );
  }

  const { access_token, refresh_token } = data.session;
  const response = NextResponse.json(
    { ok: true, access_token, refresh_token },
    { headers: noStore },
  );
  pendingCookies.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options),
  );
  return response;
}
