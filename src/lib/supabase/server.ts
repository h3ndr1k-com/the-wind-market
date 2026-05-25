import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createServerClient as createSSRClient } from "@supabase/ssr";
import { cookies } from "next/headers";

function getEnvVar(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Cookie-aware session client — reads/writes the auth session from Next.js
 * cookies. Use in route handlers and server components that need to know who
 * the current user is. setAll silently no-ops in read-only server components.
 */
export async function createSessionClient() {
  const cookieStore = await cookies();
  return createSSRClient(
    getEnvVar("NEXT_PUBLIC_SUPABASE_URL"),
    getEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Server components are read-only — ignore.
          }
        },
      },
    }
  );
}

/** Anon-key client (no session). Safe for reads that RLS permits without auth. */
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
