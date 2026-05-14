"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function ProfileBanner() {
  const pathname = usePathname();
  const next = pathname && pathname !== "/welcome" ? `?next=${encodeURIComponent(pathname)}` : "";

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-0 inset-x-0 z-[120] h-11 bg-primary text-on-primary border-b border-primary/40 shadow-sm"
    >
      <div className="h-full max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="material-symbols-outlined text-[18px] shrink-0"
            aria-hidden
          >
            account_circle
          </span>
          <p className="text-[13px] sm:text-sm font-medium truncate">
            <span className="hidden sm:inline">Complete your profile to see personalized wind &amp; flight results.</span>
            <span className="sm:hidden">Complete your profile for personalized results.</span>
          </p>
        </div>
        <Link
          href={`/welcome${next}`}
          className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-on-primary/15 hover:bg-on-primary/25 transition-colors text-[12px] sm:text-[13px] font-semibold uppercase tracking-wider"
        >
          Complete profile
          <span className="material-symbols-outlined text-[16px]" aria-hidden>
            arrow_forward
          </span>
        </Link>
      </div>
    </div>
  );
}
