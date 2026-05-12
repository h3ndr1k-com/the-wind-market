"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useProfile } from "@/hooks/useProfile";

const EXEMPT_PREFIXES = ["/welcome", "/privacy", "/terms", "/safety", "/support", "/api"];

function isExemptPath(pathname: string | null): boolean {
  if (!pathname) return true;
  return EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function RequireProfile({ children }: { children: React.ReactNode }) {
  const { profile, mounted } = useProfile();
  const router = useRouter();
  const pathname = usePathname();

  const exempt = isExemptPath(pathname);
  const hasProfile = Boolean(profile.homeAirport && profile.email);

  useEffect(() => {
    if (!mounted) return;
    if (exempt) return;
    if (!hasProfile) router.replace("/welcome");
  }, [mounted, exempt, hasProfile, router]);

  if (exempt) return <>{children}</>;
  if (!mounted) return null;
  if (!hasProfile) return null;
  return <>{children}</>;
}
