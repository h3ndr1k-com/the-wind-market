import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";

// POST { email } → { allowed: boolean }
// Only enforced when BETA_INVITE_ONLY=true. When unset, always returns allowed.
export async function POST(request: NextRequest) {
  const { email } = await request.json() as { email?: string };
  if (!email) return NextResponse.json({ allowed: false }, { status: 400 });

  if (process.env.BETA_INVITE_ONLY !== "true") {
    return NextResponse.json({ allowed: true });
  }

  const supabase = createServiceClient();
  const { data } = await supabase
    .from("beta_signups")
    .select("id")
    .ilike("email", email.trim())
    .limit(1)
    .maybeSingle();

  return NextResponse.json({ allowed: !!data });
}
