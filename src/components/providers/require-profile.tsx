"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useProfile } from "@/hooks/useProfile";
import { ProfileBanner } from "./profile-banner";

const EXEMPT_PREFIXES = ["/welcome", "/privacy", "/terms", "/safety", "/support", "/api"];

function isExemptPath(pathname: string | null): boolean {
  if (!pathname) return true;
  return EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function RequireProfile({ children }: { children: React.ReactNode }) {
  const { profile, mounted } = useProfile();
  const pathname = usePathname();

  const exempt = isExemptPath(pathname);
  // "Completed" = user has gone through /welcome at least once (durable
  // timestamp), NOT "both fields are populated right now". This way
  // clearing a field later in /profile doesn't re-trigger the nag.
  const hasCompleted = Boolean(profile.completedAt);
  const showBanner = mounted && !exempt && !hasCompleted;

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
