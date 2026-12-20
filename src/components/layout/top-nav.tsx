"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { ThemeSwitch } from "@/components/ui/theme-switch-button";
import { useProfile } from "@/hooks/useProfile";
import { useUnreadCount } from "@/hooks/useUnreadCount";
import { GlobalSearchModal } from "@/components/search/global-search-modal";
import { useProfilePrompt } from "@/components/providers/require-profile";

interface TopNavProps {
  activeTab?: "explore" | "favorites" | "community" | "blog" | "profile" | "messages";
}

export function TopNav({ activeTab }: TopNavProps) {
  // `user` is used only for the alert-dot decoration on the profile icon —
  // NOT for the link target (that's always /profile; middleware gates it).
  const { profile, setProfile, mounted, user } = useProfile();
  const unread = useUnreadCount();
  const profilePrompt = useProfilePrompt();
  const [alertOpen, setAlertOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Toggles persist via the user profile so the bell + the profile page stay
  // in sync (single source of truth = localStorage). Until the profile is
  // hydrated, default to "off" so the bell badge doesn't flash on every load.
  const alertWind = mounted ? profile.notifications.alertWind : false;
  const alertWindValue = mounted ? profile.notifications.alertWindValue : false;
  const alertFlight = mounted ? profile.notifications.alertFlight : false;
  const hasAlert = alertWind || alertWindValue || alertFlight;

  const setAlert = (key: "alertWind" | "alertWindValue" | "alertFlight", value: boolean) => {
    setProfile((prev) => ({
      ...prev,
      notifications: { ...prev.notifications, [key]: value },
    }));
  };

  // Close popover on outside click. Listen to both pointerdown (mouse + touch)
  // and keydown so Escape also dismisses — iOS Safari fires synthesized
  // mousedown for taps, but pointerdown is the modern unified event.
  useEffect(() => {
    if (!alertOpen) return;
    function handlePointer(e: PointerEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAlertOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setAlertOpen(false);
    }
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [alertOpen]);

  return (
    <>
    <nav className="fixed top-[var(--profile-banner-h,0px)] w-full z-[110] bg-surface-dim/40 backdrop-blur-xl flex justify-between items-center px-4 sm:px-6 py-3 sm:py-4 transition-[top] duration-200">
      <Link href="/" prefetch={false} className="flex items-center gap-2 min-w-0">
        <span className="hidden sm:inline-block shrink-0">
          <span className="material-symbols-outlined text-primary">waves</span>
        </span>
        <span className="text-sm sm:text-xl font-black text-primary tracking-wide uppercase font-headline truncate">
          <span className="hidden sm:inline">The Wind Market</span>
          <span className="sm:hidden">Wind Market</span>
        </span>
        <span className="inline-block shrink-0 rounded-full bg-primary/15 text-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider leading-none">
          Beta
        </span>
      </Link>

      <div className="hidden md:flex items-center gap-8">
        <Link
          href="/deals"
          prefetch={false}
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "explore"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Explore
        </Link>
        <Link
          href="/favorites"
          prefetch={false}
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "favorites"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Favorites
        </Link>
        <Link
          href="/community"
          prefetch={false}
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "community"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Community
        </Link>
        <Link
          href="/blog"
          prefetch={false}
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "blog"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Blog
        </Link>
      </div>

      <div className="flex items-center gap-1 sm:gap-3">
        <ThemeSwitch />
        <button
          onClick={() => setSearchOpen(true)}
          aria-label="Search"
          className="inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full text-on-surface-variant hover:text-primary active:bg-surface-container-high transition-colors"
        >
          <span className="material-symbols-outlined text-xl! sm:text-2xl!">search</span>
        </button>

        {/* Messages — desktop only; mobile reaches it via the bottom-nav tab */}
        <Link
          href="/messages"
          prefetch={false}
          aria-label={unread > 0 ? `Messages — ${unread} unread` : "Messages"}
          className={`hidden md:inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full active:bg-surface-container-high transition-colors ${
            activeTab === "messages"
              ? "text-primary"
              : "text-on-surface-variant hover:text-primary"
          }`}
        >
          {/* Icon-font spans can't be badged directly — wrap them. */}
          <span className="relative">
            <span className="material-symbols-outlined text-xl! sm:text-2xl!">forum</span>
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-primary ring-2 ring-surface-dim" />
            )}
          </span>
        </Link>

        {/* Alert bell */}
        <div className="relative" ref={popoverRef}>
          <button
            onClick={() => setAlertOpen(!alertOpen)}
            aria-label={hasAlert ? "Alerts — active" : "Alerts"}
            aria-expanded={alertOpen}
            className={`inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full active:bg-surface-container-high transition-colors relative ${
              hasAlert ? "text-primary" : "text-on-surface-variant hover:text-primary"
            }`}
          >
            <span className="material-symbols-outlined text-xl! sm:text-2xl!">
              {hasAlert ? "notifications_active" : "notifications"}
            </span>
            {hasAlert && (
              <span className="absolute top-2 right-2 w-2 h-2 bg-primary rounded-full" />
            )}
          </button>

          {alertOpen && (
            <div
              role="dialog"
              aria-label="Alert settings"
              className="absolute right-0 top-full mt-2 w-[min(18rem,calc(100vw-1rem))] glass-card rounded-xl border border-outline-variant/20 shadow-xl p-3 sm:p-4 space-y-1"
            >
              <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant px-1 pb-1">
                Set Alerts
              </h4>
              <label className="flex items-center gap-3 cursor-pointer group min-h-[44px] px-1 py-2 -mx-1 rounded-lg active:bg-surface-container-high/60">
                <input
                  type="checkbox"
                  checked={alertWind}
                  onChange={(e) => setAlert("alertWind", e.target.checked)}
                  className="w-5 h-5 rounded border-outline-variant accent-primary shrink-0"
                />
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-tertiary text-lg">air</span>
                  <span className="text-sm font-medium text-on-surface group-hover:text-primary transition-colors">
                    Best Wind
                  </span>
                </div>
              </label>
              <label className="flex items-center gap-3 cursor-pointer group min-h-[44px] px-1 py-2 -mx-1 rounded-lg active:bg-surface-container-high/60">
                <input
                  type="checkbox"
                  checked={alertWindValue}
                  onChange={(e) => setAlert("alertWindValue", e.target.checked)}
                  className="w-5 h-5 rounded border-outline-variant accent-primary shrink-0"
                />
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-tertiary text-lg">savings</span>
                  <span className="text-sm font-medium text-on-surface group-hover:text-primary transition-colors">
                    Best Wind Value
                  </span>
                </div>
              </label>
              <label className="flex items-center gap-3 cursor-pointer group min-h-[44px] px-1 py-2 -mx-1 rounded-lg active:bg-surface-container-high/60">
                <input
                  type="checkbox"
                  checked={alertFlight}
                  onChange={(e) => setAlert("alertFlight", e.target.checked)}
                  className="w-5 h-5 rounded border-outline-variant accent-primary shrink-0"
                />
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-tertiary text-lg">flight</span>
                  <span className="text-sm font-medium text-on-surface group-hover:text-primary transition-colors">
                    Lowest Flight Price
                  </span>
                </div>
              </label>
              <Link
                href="/profile#alerts"
                prefetch={false}
                onClick={() => setAlertOpen(false)}
                className="flex items-center justify-between gap-2 mt-2 pt-3 border-t border-outline-variant/15 text-[11px] font-bold uppercase tracking-widest text-primary hover:text-primary/80 transition-colors min-h-[44px]"
              >
                <span>Configure thresholds</span>
                <span className="material-symbols-outlined text-base">arrow_forward</span>
              </Link>
            </div>
          )}
        </div>

        {/* After the welcome visits, a new rider keeps this compact prompt
            instead of the full-width bar. Never shown when signed in. On
            phones it stands in for the profile icon (same /profile target)
            so the logo keeps its room. */}
        {profilePrompt === "button" && (
          <Link
            href="/profile"
            prefetch={false}
            aria-label="Complete profile"
            className="inline-flex items-center h-8 px-2.5 sm:px-3 rounded-full bg-primary text-on-primary text-[11px] sm:text-xs font-semibold uppercase sm:tracking-wider whitespace-nowrap hover:bg-primary/90 transition-colors"
          >
            <span className="sm:hidden">Set up</span>
            <span className="hidden sm:inline">Complete profile</span>
          </Link>
        )}

        {/* ALWAYS link to /profile. Middleware reads the auth cookie (which
            the browser sends on every request even when JS can't read it —
            the Brave/Arc blind spot) and redirects unauthed users to
            /login?from=/profile. No client-side auth check here: the link
            target must never depend on getSession/onAuthStateChange, which
            race and flip user=null after a valid signin, sending authed
            users to /login → (middleware) → homepage. */}
        <Link
          href="/profile"
          prefetch={false}
          className={`${profilePrompt === "button" ? "hidden sm:inline-flex" : "inline-flex"} items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full transition-colors relative ${
            activeTab === "profile"
              ? "text-primary"
              : "text-on-surface-variant hover:text-primary"
          }`}
          aria-label={hasAlert ? "Profile — alerts active" : "Profile"}
        >
          <span className="material-symbols-outlined text-xl! sm:text-2xl!">account_circle</span>
          {user && hasAlert && (
            <span
              className="absolute top-2 right-2 w-2 h-2 bg-primary rounded-full ring-2 ring-surface-dim"
              aria-hidden="true"
            />
          )}
        </Link>
      </div>
    </nav>
    <GlobalSearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
