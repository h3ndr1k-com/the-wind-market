import { createServerClient } from "@supabase/ssr";

/**
 * Public community feeds (recent trips, recent reviews, compact riders) are the
 * same for every visitor. Querying them without the visitor's auth cookies
 * makes that true by construction (RLS sees the anon role only), so the
 * response can be cached at the CDN without leaking anything per-user.
 */
export function anonSupabaseClient() {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => [], setAll() {} } },
  );
}

// One minute fresh at the edge, then served stale for up to 10 minutes while
// it refreshes in the background. New posts show up within about a minute.
export const PUBLIC_FEED_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=600";
