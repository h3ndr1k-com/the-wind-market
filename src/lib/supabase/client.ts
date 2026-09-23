import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

// Singleton — every call returns the same in-memory client.
//
// @supabase/ssr's createBrowserClient holds GoTrue session state in memory
// (plus a cookie mirror). When we used to call it fresh on every hook
// (useAuth, useProfile, scheduleSave, saveNow, subscribeRealtime) each call
// produced an independent client with its own session listener and its own
// cookie writer. Two failure modes followed:
//
//   1. setSession(tokens) called on instance A wrote the cookie async; when
//      instance B was constructed milliseconds later and immediately ran
//      .from("profiles").upsert(...), B read the cookie store before A's
//      write was flushed, sent the request with no Authorization header,
//      PostgREST saw an anon request, RLS WITH CHECK rejected the insert,
//      and the profile silently failed to save.
//
//   2. Multiple auth-state-change listeners — one per instance — meant a
//      single SIGNED_IN event fanned out N times, each one calling
//      loadAuthedProfile and racing to upsert the new-user row.
//
// Singleton fixes both: setSession mutates one in-memory session that every
// subsequent .from(...) call reuses synchronously. Only one listener is
// registered per page lifetime. This is the pattern the @supabase/ssr docs
// use in their Next.js examples; we just hadn't made it explicit here.
//
// Public pages must boot with no env vars. createBrowserClient throws if
// URL/anon key are missing, which used to crash the root ProfileProvider
// ("Application error: a client-side exception") on every discovery page.
let client: SupabaseClient | null = null;

export function isSupabaseBrowserConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export function createBrowserSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseBrowserConfigured()) {
    return null;
  }
  if (typeof window === "undefined") {
    // SSR safety net — should never be reached in real code paths but a
    // mis-imported "use client" can pull this into a server render. Returning
    // a throwaway client is safer than crashing the build.
    return createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }
  if (client) return client;
  client = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
  return client;
}
