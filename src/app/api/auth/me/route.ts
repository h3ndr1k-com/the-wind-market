import { NextResponse } from "next/server";
import { createSessionClient } from "@/lib/supabase/server";

// Returns the server-validated current user. Used as a fallback by useAuth
// when the browser Supabase client can't read the session from cookies
// (privacy browsers, cookie storage mismatches, etc.) — the server can
// always read HTTP cookies regardless of document.cookie visibility.
export async function GET() {
  try {
    const supabase = await createSessionClient();
    const { data: { user } } = await supabase.auth.getUser();
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ user: null });
  }
}
