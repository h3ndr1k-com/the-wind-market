import { isSupabaseConfigured, authUnconfiguredResponse } from "@/lib/supabase/configured";
import { NextRequest, NextResponse } from "next/server";
import { createSessionClient, createServiceClient } from "@/lib/supabase/server";
import { logServerError } from "@/lib/api-errors";

// POST { password } → { ok: true } on success.
//
// Server-side password update for the currently authed user. Reads the user
// id from the request's session cookie, then uses the service-role admin
// client to set encrypted_password. This bypasses the browser Supabase SDK
// entirely — which is critical because supabase.auth.updateUser({password})
// hangs in some browsers (Brave with shields, Arc, Safari private) when the
// SDK can't read its in-memory session state. The HTTP session cookie is
// always readable server-side, so this route works regardless of browser.
//
// Used by /welcome's invitee-mode submit handler. Not protected by middleware
// — it does its own auth via the session cookie because the goal IS to act
// on the authed user; if there's no session, we 401 with a clear message.
export async function POST(request: NextRequest) {
  let body: { password?: string };
  try {
    body = (await request.json()) as { password?: string };
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const password = body?.password;
  if (!password || typeof password !== "string") {
    return NextResponse.json({ error: "missing_password" }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 },
    );
  }

  // Resolve the authed user from the request's session cookie. getUser()
  // hits Supabase's auth endpoint to validate the JWT — don't use getSession
  // which reads the cookie without re-validation.
  if (!isSupabaseConfigured()) return authUnconfiguredResponse();
  const supabase = await createSessionClient();
  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();
  if (userErr || !user) {
    return NextResponse.json(
      { error: "no_session" },
      { status: 401 },
    );
  }

  // Set the password using the service-role admin client. updateUserById
  // bypasses RLS and works without the user's current password (which is
  // exactly what invitees need — they don't have one yet).
  const admin = createServiceClient();
  const { error: updateErr } = await admin.auth.admin.updateUserById(user.id, {
    password,
  });
  if (updateErr) {
    return NextResponse.json(
      { error: logServerError("auth/set-password", updateErr) },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
