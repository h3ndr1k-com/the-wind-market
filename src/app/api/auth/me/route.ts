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

// Returns the server-validated current user. Used as a fallback by useAuth
// when the browser Supabase client can't read the session from cookies.
export async function GET() {
  try {
    const supabase = await createSessionClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    console.log(
      `[api/auth/me] user=${user?.id ?? "null"} email=${user?.email ?? "-"} err=${error?.message ?? "-"}`,
    );
    return NextResponse.json(
      { user },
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
      { user: null },
      {
        headers: {
          "Cache-Control": "private, no-store, must-revalidate",
          Vary: "Cookie",
        },
      },
    );
  }
}
