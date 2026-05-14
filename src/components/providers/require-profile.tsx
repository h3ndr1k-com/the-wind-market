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
  const hasProfile = Boolean(profile.homeAirport && profile.email);
  const showBanner = mounted && !exempt && !hasProfile;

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
