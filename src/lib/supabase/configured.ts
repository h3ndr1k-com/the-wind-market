import { NextResponse } from "next/server";

/** True when anon Supabase env is present (public community + messaging). */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

/** Signup-style graceful degradation when auth backends are unset. */
export function authUnconfiguredResponse() {
  return NextResponse.json({ error: "auth_unconfigured" }, { status: 503 });
}
