import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

// Upserts the authenticated user's profile. Same architecture as
// /api/profile/load — cookies validate the user, service role does the write.
//
// SECURITY: we forcibly overwrite body.user_id and body.email with the values
// from the authenticated session. The client cannot upsert into someone
// else's row even by spoofing the JSON payload — RLS-equivalent behavior
// achieved by trusting only the server-validated user.
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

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
      `[api/profile/save] not authenticated err=${authError?.message ?? "no user"}`,
    );
    return NextResponse.json({ error: "not_authenticated" }, {
      status: 401,
      headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
    });
  }

  // Force the row's identity columns to the authenticated user's values.
  const row = {
    ...body,
    user_id: user.id,
    email: user.email ?? (body.email as string | undefined) ?? "",
  };

  const service = createServiceClient();
  const { data, error } = await service
    .from("profiles")
    .upsert(row, { onConflict: "user_id" })
    .select()
    .single();

  if (error) {
    console.error(`[api/profile/save] db error: ${error.message}`, error);
    return NextResponse.json({ error: error.message }, {
      status: 500,
      headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
    });
  }

  console.log(`[api/profile/save] saved profile for user=${user.id}`);
  return NextResponse.json({ profile: data }, {
    headers: { "Cache-Control": "private, no-store, must-revalidate", Vary: "Cookie" },
  });
}
