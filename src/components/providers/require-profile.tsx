"use client";

import { useEffect } from "react";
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
  "/api",
  "/gate",
];

function isExemptPath(pathname: string | null): boolean {
  if (!pathname) return true;
  return EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function RequireProfile({ children }: { children: React.ReactNode }) {
  // useProfile.user is the source of truth (resolves via /api/profile/load).
  // mounted=true means resolution is complete (either user authed and profile
  // loaded, or 3s timeout fired with no user — both definitive states).
  const { profile, mounted, user } = useProfile();
  const pathname = usePathname();

  const exempt = isExemptPath(pathname);
  // Show the banner when:
  //   • anonymous user who hasn't completed onboarding (no completedAt)
  //   • authenticated user who hasn't set a display name yet (just signed up)
  const hasCompleted = Boolean(profile.completedAt);
  const showBanner =
    mounted &&
    !exempt &&
    ((!user && !hasCompleted) || (!!user && !profile.name));

  useEffect(() => {
    const root = document.documentElement;
    // Until profile resolution completes, keep the pre-hydration reserve
    // exactly as the layout.tsx themeScript guessed it. showBanner is false
    // while !mounted, so syncing it here stripped the reserve on hydration
    // and re-added it when the profile resolved — two 76px whole-page
    // bounces, 0.18 CLS on /deals, and a visible flicker.
    if (!mounted) return;
    if (showBanner) {
      root.setAttribute("data-profile-banner", "true");
    } else {
      root.removeAttribute("data-profile-banner");
    }
  }, [mounted, showBanner]);

  return (
    <>
      {showBanner && <ProfileBanner />}
      {children}
    </>
  );
}
