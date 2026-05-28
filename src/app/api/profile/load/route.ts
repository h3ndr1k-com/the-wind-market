import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

// Loads the authenticated user's profile row. Bypasses the browser supabase
// client entirely — auth is validated server-side via cookies, and the SELECT
// runs through the service role so we never depend on the singleton client's
// in-memory session state being correctly primed (the failure mode that hid
// behind the silent-upsert bug for two days).
export async function GET(request: NextRequest) {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll() {},
      },
    },
  );

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (!user || authError) {
    console.log(
      `[api/profile/load] not authenticated err=${authError?.message ?? "no user"}`,
    );
    return NextResponse.json({ profile: null }, {
      status: 401,
      headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
    });
  }

  // Service role bypasses RLS for the SELECT. The user_id filter ensures we
  // only ever read this specific user's row, so this is equivalent to what
  // RLS would have enforced anyway — we just get a deterministic result
  // instead of one that depends on the browser client's session state.
  const service = createServiceClient();
  const { data, error } = await service
    .from("profiles")
    .select("*")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error(`[api/profile/load] db error: ${error.message}`);
    return NextResponse.json({ profile: null, error: error.message }, {
      status: 500,
      headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
    });
  }

  console.log(`[api/profile/load] user=${user.id} profile=${data ? "exists" : "null"}`);
  return NextResponse.json({ profile: data }, {
    headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
  });
}
