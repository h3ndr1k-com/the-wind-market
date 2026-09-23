"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export type SportMode = "kite" | "wing" | "windsurf";

export const SPORT_MODES: SportMode[] = ["kite", "wing", "windsurf"];

function isSportMode(v: unknown): v is SportMode {
  return v === "kite" || v === "wing" || v === "windsurf";
}

interface SportModeContextProps {
  sportMode: SportMode;
  setSportMode: (mode: SportMode) => void;
}

const SportModeContext = createContext<SportModeContextProps | undefined>(
  undefined
);

export function SportModeProvider({ children }: { children: React.ReactNode }) {
  const [sportMode, setSportModeState] = useState<SportMode>("kite");
  const [mounted, setMounted] = useState(false);
  const userIdRef = useRef<string | null>(null);

  // On mount: read localStorage first (instant), then Supabase (if authed) wins.
  useEffect(() => {
    const stored = window.localStorage.getItem("sportMode");
    if (isSportMode(stored)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR hydration
      setSportModeState(stored);
    }
    setMounted(true);

    // Listen for auth changes so we can sync sport ↔ Supabase.
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      const uid = session?.user?.id ?? null;
      userIdRef.current = uid;
      if (!uid) return;

      // Pull the sport column from the user's profile row.
      const { data } = await supabase
        .from("profiles")
        .select("sport")
        .eq("user_id", uid)
        .maybeSingle();

      if (data && isSportMode(data.sport)) {
        // DB has a sport — take it as source of truth.
        setSportModeState(data.sport);
        window.localStorage.setItem("sportMode", data.sport);
      } else {
        // DB has no sport yet (new user). Push localStorage value to DB so it
        // syncs on subsequent sign-ins from other devices.
        const lsSport = window.localStorage.getItem("sportMode");
        const sportToWrite = isSportMode(lsSport) ? lsSport : "kite";
        supabase
          .from("profiles")
          .upsert({ user_id: uid, sport: sportToWrite }, { onConflict: "user_id" })
          .then(({ error }) => {
            if (error) console.error("[sport sync] initial write failed:", error.message);
          });
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const setSportMode = (mode: SportMode) => {
    setSportModeState(mode);
    window.localStorage.setItem("sportMode", mode);

    // Persist to Supabase so the choice syncs across devices.
    const uid = userIdRef.current;
    if (uid) {
      const supabase = createBrowserSupabaseClient();
      if (!supabase) return;
      supabase
        .from("profiles")
        .upsert({ user_id: uid, sport: mode }, { onConflict: "user_id" })
        .then(({ error }) => {
          if (error) console.error("[sport sync] upsert failed:", error.message);
        });
    }
  };

  // Prevent hydration mismatch by optionally fading in or just rendering children
  // Always wrap with Provider so hooks don't error during SSR
  return (
    <SportModeContext.Provider value={{ sportMode, setSportMode }}>
      <div style={{ visibility: mounted ? "visible" : "hidden", display: "contents" }}>
        {children}
      </div>
    </SportModeContext.Provider>
  );
}

export function useSportMode() {
  const context = useContext(SportModeContext);
  if (context === undefined) {
    throw new Error("useSportMode must be used within a SportModeProvider");
  }
  return context;
}
