import { NextRequest, NextResponse } from "next/server";
import { createSessionClient, createServiceClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createSessionClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data.user?.email) {
      // Stamp activated_at on the beta_signups row the first time this email signs in.
      // Fire-and-forget — don't block the redirect on this.
      const email = data.user.email;
      const admin = createServiceClient();
      admin
        .from("beta_signups")
        .update({ activated_at: new Date().toISOString() })
        .ilike("email", email)
        .is("activated_at", null)
        .then(() => {});

      return NextResponse.redirect(`${origin}/profile`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=invalid-link`);
}
