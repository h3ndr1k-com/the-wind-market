import { NextResponse } from "next/server";
import { createSessionClient } from "@/lib/supabase/server";

// Force this route to run on every request — never cached. The response is
// per-user and must vary by cookie. Without these, Vercel's CDN can serve a
// cached `{user:null}` response (from an unauthenticated request) to an
// authenticated one, keeping useAuth stuck at user=null and reproducing the
// sign-in loop.
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

// Returns the server-validated current user AND the session tokens that the
// browser client needs to make authenticated DB calls. Used as a fallback
// by useAuth + useProfile when the browser Supabase client can't read the
// session from cookies.
//
// Why tokens too: identifying the user is only half the job. The supabase
// browser client also needs an in-memory session to set the Authorization
// header on `.from(...).upsert(...)` calls — without it, PostgREST sees an
// anonymous request, auth.uid() returns NULL, and the row-level-security
// WITH CHECK rejects every write. Symptom: useProfile thinks you're
// signed in, fires the upsert, server logs an INSERT attempt, and the
// profiles table stays empty.
//
// Cookie session is HTTP-only by design, so the JS-side client can't read
// it directly. Exposing the tokens here is safe — the request is already
// authenticated via those same cookies, so we're handing the user back
// the credentials that already belong to them.
export async function GET() {
  try {
    const supabase = await createSessionClient();
    // getUser() forces a fresh JWT validation; getSession() then returns the
    // tokens. Running both is fine — getSession just reads from the same
    // cookie store we already accessed.
    const { data: { user }, error } = await supabase.auth.getUser();
    const { data: { session } } = await supabase.auth.getSession();
    console.log(
      `[api/auth/me] user=${user?.id ?? "null"} email=${user?.email ?? "-"} hasSession=${!!session} err=${error?.message ?? "-"}`,
    );
    return NextResponse.json(
      {
        user,
        access_token: session?.access_token ?? null,
        refresh_token: session?.refresh_token ?? null,
      },
      {
        headers: {
          "Cache-Control": "private, no-store, must-revalidate",
          Vary: "Cookie",
        },
      },
    );
  } catch (err) {
    console.error(
      `[api/auth/me] exception: ${err instanceof Error ? err.message : "unknown"}`,
    );
    return NextResponse.json(
      { user: null, access_token: null, refresh_token: null },
      {
        headers: {
          "Cache-Control": "private, no-store, must-revalidate",
          Vary: "Cookie",
        },
      },
    );
  }
}
