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
  "/photo-credits",
  "/api",
];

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
  // Accounts filled in on /profile before Save stamped completedAt.
  if (input.signedIn && input.name.trim()) return false;
  return true;
}

export function RequireProfile({ children }: { children: React.ReactNode }) {
  // useProfile.user is the source of truth (resolves via /api/profile/load).
  // mounted=true means resolution is complete (either user authed and profile
  // loaded, or 3s timeout fired with no user — both definitive states).
  const { profile, mounted, user } = useProfile();
  const pathname = usePathname();

  const exempt = isExemptPath(pathname);
  const showBanner = shouldShowProfileBanner({
    mounted,
    exempt,
    completedAt: profile.completedAt,
    signedIn: !!user,
    name: profile.name ?? "",
  });

  useEffect(() => {
    // Until profile resolution completes, leave the attribute alone: the
    // inline head script (layout.tsx themeScript) already reserved banner
    // space BEFORE first paint from localStorage. Removing it here during
    // the not-yet-mounted window and re-adding it seconds later pushed the
    // whole page down — the 0.18 CLS measured on /deals mobile.
    if (!mounted) return;
    const root = document.documentElement;
    if (showBanner) {
      root.setAttribute("data-profile-banner", "true");
    } else {
      root.removeAttribute("data-profile-banner");
    }
  }, [showBanner, mounted]);

  return (
    <>
      {showBanner && <ProfileBanner />}
      {children}
    </>
  );
}
