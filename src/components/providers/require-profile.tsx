"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useProfile } from "@/hooks/useProfile";
import { ProfileBanner } from "./profile-banner";

const EXEMPT_PREFIXES = [
  "/profile",   // user is already managing their profile here
  "/login",
  "/welcome",
  "/auth",      // invite onboarding (/auth/setup) etc. — user is mid-signup,
                // don't nag them to "complete your profile" while they're
                // literally creating it
  "/privacy",
  "/terms",
  "/safety",
  "/support",
  "/photo-credits",
  "/api",
];

/** Browser sessions that get the full welcome bar before it shrinks to a nav button. */
export const WELCOME_VISITS = 2;
/** localStorage: how many sessions have shown the welcome bar. */
export const WELCOME_VISITS_KEY = "kite_profile_welcome_visits";
/** localStorage: when the welcome bar was last seen (ms since epoch). */
export const WELCOME_LAST_KEY = "kite_profile_welcome_last";
/** A gap longer than this starts a new visit. New tabs inside it don't count again. */
export const WELCOME_VISIT_GAP_MS = 30 * 60 * 1000;

function isExemptPath(pathname: string | null): boolean {
  if (!pathname) return true;
  return EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Shared rule for the inline head script and RequireProfile — keep in sync. */
export function shouldShowProfileBanner(input: {
  mounted: boolean;
  exempt: boolean;
  completedAt: string | null;
  signedIn: boolean;
  name: string;
}): boolean {
  if (!input.mounted || input.exempt) return false;
  if (input.completedAt) return false;
  // A signed-in rider is never asked to complete a profile: their account is
  // the profile, and /profile is one tap away in the nav.
  if (input.signedIn) return false;
  return true;
}

export type ProfilePrompt = "bar" | "button" | null;

/**
 * New visitors get the welcome bar for their first WELCOME_VISITS sessions;
 * after that only a compact nav button. Mirrors the inline head script.
 */
export function profilePromptMode(input: {
  show: boolean;
  welcomeVisits: number;
  welcomedThisSession: boolean;
}): ProfilePrompt {
  if (!input.show) return null;
  if (input.welcomedThisSession || input.welcomeVisits < WELCOME_VISITS) return "bar";
  return "button";
}

function readWelcomeState(): { welcomeVisits: number; welcomedThisSession: boolean } {
  try {
    const visits = Number(localStorage.getItem(WELCOME_VISITS_KEY) ?? 0);
    const last = Number(localStorage.getItem(WELCOME_LAST_KEY) ?? 0);
    return {
      welcomeVisits: Number.isFinite(visits) ? visits : 0,
      welcomedThisSession: last > 0 && Date.now() - last < WELCOME_VISIT_GAP_MS,
    };
  } catch {
    // Storage blocked: count nothing, so the rider sees the button, not a bar
    // that could never go away.
    return { welcomeVisits: WELCOME_VISITS, welcomedThisSession: false };
  }
}

export function RequireProfile({ children }: { children: React.ReactNode }) {
  // useProfile.user is the source of truth (resolves via /api/profile/load).
  // mounted=true means resolution is complete (either user authed and profile
  // loaded, or 3s timeout fired with no user — both definitive states).
  const { profile, mounted, user } = useProfile();
  const pathname = usePathname();
  const [welcome, setWelcome] = useState<ReturnType<typeof readWelcomeState> | null>(null);
  // This page load already counted its visit (in-app navigation re-runs the effect).
  const countedRef = useRef(false);

  const exempt = isExemptPath(pathname);
  const show = shouldShowProfileBanner({
    mounted,
    exempt,
    completedAt: profile.completedAt,
    signedIn: !!user,
    name: profile.name ?? "",
  });
  const prompt = welcome ? profilePromptMode({ show, ...welcome }) : null;
  const showBanner = prompt === "bar";

  useEffect(() => {
    // Read once per page load, after hydration (storage is client-only).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of browser storage after mount.
    setWelcome(readWelcomeState());
  }, []);

  useEffect(() => {
    // A new visit counts once; every page with the bar, including in-app
    // navigation (pathname), keeps the visit open.
    if (!showBanner || !welcome) return;
    try {
      if (!welcome.welcomedThisSession && !countedRef.current) {
        countedRef.current = true;
        localStorage.setItem(WELCOME_VISITS_KEY, String(welcome.welcomeVisits + 1));
      }
      localStorage.setItem(WELCOME_LAST_KEY, String(Date.now()));
    } catch {
      // Storage blocked: nothing to count.
    }
  }, [showBanner, welcome, pathname]);

  useEffect(() => {
    // Until profile resolution completes, leave the attribute alone: the
    // inline head script (layout.tsx themeScript) already reserved banner
    // space BEFORE first paint from localStorage. Removing it here during
    // the not-yet-mounted window and re-adding it seconds later pushed the
    // whole page down — the 0.18 CLS measured on /deals mobile.
    if (!mounted || !welcome) return;
    const root = document.documentElement;
    if (showBanner) {
      root.setAttribute("data-profile-banner", "true");
    } else {
      root.removeAttribute("data-profile-banner");
    }
    // The nav pill is shown by CSS from this attribute, which the head
    // script sets before first paint, so the nav does not shift on hydration.
    if (prompt === "button") {
      root.setAttribute("data-profile-prompt", "button");
    } else {
      root.removeAttribute("data-profile-prompt");
    }
  }, [showBanner, prompt, mounted, welcome]);

  return (
    <>
      {showBanner && <ProfileBanner />}
      {children}
    </>
  );
}
