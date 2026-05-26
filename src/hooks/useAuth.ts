"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();

    // Safety net: if getSession() rejects (network blip, Supabase 503,
    // service-worker interception), still flip loading=false so the UI
    // doesn't hang on the skeleton forever. The profile button rendering
    // in top-nav depends on this resolving — otherwise the icon is gone.
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        setUser(session?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });

    // Hard timeout: even if getSession() never resolves AND never rejects
    // (which has happened with stale GoTrue tokens), flip loading after 3s.
    const fallbackId = setTimeout(() => setLoading(false), 3000);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => {
      clearTimeout(fallbackId);
      subscription.unsubscribe();
    };
  }, []);

  return { user, loading };
}
