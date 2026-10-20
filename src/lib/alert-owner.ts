import { NextResponse } from "next/server";
import { createSessionClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/configured";

/** Session identity is the only authority; legacy claims are checked again in SQL. */
export async function requireAlertOwner() {
  if (!isSupabaseConfigured()) {
    return { response: NextResponse.json({ error: "auth_unconfigured" }, { status: 503 }) };
  }
  try {
    const client = await createSessionClient();
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) {
      return { response: NextResponse.json({ error: "not_authenticated" }, { status: 401 }) };
    }
    if (!user.email || !user.email_confirmed_at) {
      return { response: NextResponse.json({ error: "email_confirmation_required" }, { status: 403 }) };
    }
    const { error: claimError } = await client.rpc("claim_legacy_alerts");
    if (claimError) {
      return { response: NextResponse.json({ error: "alerts_unavailable" }, { status: 503 }) };
    }
    return { owner: { id: user.id, email: user.email } };
  } catch {
    return { response: NextResponse.json({ error: "auth_unavailable" }, { status: 503 }) };
  }
}
