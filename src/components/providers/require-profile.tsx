"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useProfile } from "@/hooks/useProfile";
import { useAuth } from "@/hooks/useAuth";
import { ProfileBanner } from "./profile-banner";

const EXEMPT_PREFIXES = [
  "/profile",   // user is already managing their profile here
  "/login",
  "/welcome",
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
  const { profile, mounted } = useProfile();
  const { user, loading: authLoading } = useAuth();
  const pathname = usePathname();

  const exempt = isExemptPath(pathname);
  // Show the banner when:
  //   • anonymous user who hasn't completed onboarding (no completedAt)
  //   • authenticated user who hasn't set a display name yet (just signed up)
  const hasCompleted = Boolean(profile.completedAt);
  const showBanner =
    mounted &&
    !authLoading &&
    !exempt &&
    ((!user && !hasCompleted) || (!!user && !profile.name));

  useEffect(() => {
    const root = document.documentElement;
    if (showBanner) {
      root.setAttribute("data-profile-banner", "true");
    } else {
      root.removeAttribute("data-profile-banner");
    }
    return () => root.removeAttribute("data-profile-banner");
  }, [showBanner]);

  return (
    <>
      {showBanner && <ProfileBanner />}
      {children}
    </>
  );
}
