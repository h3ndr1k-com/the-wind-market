import { NextRequest, NextResponse } from "next/server";
import { createSessionClient } from "@/lib/supabase/server";

// POST { email, token } → { ok: true } and Set-Cookie on the response.
// Server-side verifyOtp guarantees the session cookies are written before
// the client's next navigation runs. The browser-side @supabase/ssr client
// has trouble persisting cookies fast enough for a same-tick window.location.
export async function POST(request: NextRequest) {
  const { email, token } = (await request.json()) as { email?: string; token?: string };
  if (!email || !token) {
    return NextResponse.json({ error: "missing_params" }, { status: 400 });
  }

  const supabase = await createSessionClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });

  if (error || !data.session) {
    return NextResponse.json(
      { error: error?.message ?? "no_session" },
      { status: 401 },
    );
  }

  return NextResponse.json({ ok: true });
}
