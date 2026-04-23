import { createClient, SupabaseClient } from "@supabase/supabase-js";

function getEnvVar(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/** Anon-key client. Safe-ish for reads that RLS permits. */
export function createServerClient(): SupabaseClient {
  return createClient(
    getEnvVar("NEXT_PUBLIC_SUPABASE_URL"),
    getEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY")
  );
}

/**
 * Service-role client — bypasses RLS. Use ONLY in server code you fully
 * control (API routes, cron handlers). Never expose to the browser.
 * The alerts table has RLS disabled for MVP, but this same client will
 * be the one that can read/write once RLS is enabled.
 */
export function createServiceClient(): SupabaseClient {
  return createClient(
    getEnvVar("NEXT_PUBLIC_SUPABASE_URL"),
    getEnvVar("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}
