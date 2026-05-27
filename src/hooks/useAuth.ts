"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    let cleanedUp = false;

    // Resolves the initial user once at mount:
    // 1. Try browser client (fast path — reads from cookie storage).
    // 2. If null, fall back to /api/auth/me (server validates HTTP cookies).
    //    This handles cases where the browser Supabase client can't read the
    //    session from document.cookie even though the server can read it
    //    from the HTTP request — common with privacy browsers and certain
    //    cookie storage configurations. Without this fallback, useAuth says
    //    user=null and the user gets stuck in a sign-in loop.
    async function resolveInitialUser() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          if (!cleanedUp) { setUser(session.user); setLoading(false); }
          return;
        }
      } catch {}

      try {
        const res = await fetch("/api/auth/me");
        const { user: serverUser } = await res.json();
        if (!cleanedUp) { setUser(serverUser ?? null); setLoading(false); }
      } catch {
        if (!cleanedUp) { setUser(null); setLoading(false); }
      }
    }

    resolveInitialUser();

    // onAuthStateChange handles live changes: SIGNED_IN (from another tab),
    // TOKEN_REFRESHED, SIGNED_OUT. Skip INITIAL_SESSION — resolveInitialUser
    // already handles it with the server fallback.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      if (!cleanedUp) {
        setUser(session?.user ?? null);
        setLoading(false);
      }
    });

    // Hard timeout — if getSession() hangs (stale GoTrue token / network
    // issue), unblock the UI rather than hanging on skeleton forever.
    const fallbackId = setTimeout(() => {
      if (!cleanedUp) setLoading(false);
    }, 5000);

    return () => {
      cleanedUp = true;
      clearTimeout(fallbackId);
      subscription.unsubscribe();
    };
  }, []);

  return { user, loading };
}
