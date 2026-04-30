"use client";

import { createContext, useContext, useEffect, useState } from "react";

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

  useEffect(() => {
    const stored = window.localStorage.getItem("sportMode");
    if (isSportMode(stored)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR hydration: localStorage isn't available during render, so the canonical Next.js pattern is to mirror it into state on mount.
      setSportModeState(stored);
    }
    setMounted(true);
  }, []);

  const setSportMode = (mode: SportMode) => {
    setSportModeState(mode);
    window.localStorage.setItem("sportMode", mode);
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
