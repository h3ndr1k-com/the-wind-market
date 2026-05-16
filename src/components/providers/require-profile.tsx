"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useProfile } from "@/hooks/useProfile";
import { ProfileBanner } from "./profile-banner";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";

// /gate is the beta password screen — running an onboarding takeover on top
// of it would be hostile UX. /welcome is the legacy notification onboarding;
// the new OnboardingFlow takes over the first-touch role so /welcome stays
// available but doesn't double-trigger.
const EXEMPT_PREFIXES = ["/welcome", "/privacy", "/terms", "/safety", "/support", "/api", "/gate"];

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
      {!exempt && <OnboardingFlow />}
    </>
  );
}
