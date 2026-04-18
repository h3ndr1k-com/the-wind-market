"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

interface TopNavProps {
  activeTab?: "explore" | "destinations" | "community" | "profile";
}

export function TopNav({ activeTab = "explore" }: TopNavProps) {
  const [alertOpen, setAlertOpen] = useState(false);
  const [alertWind, setAlertWind] = useState(false);
  const [alertFlight, setAlertFlight] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const hasAlert = alertWind || alertFlight;

  // Close popover on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAlertOpen(false);
      }
    }
    if (alertOpen) {
      document.addEventListener("mousedown", handleClick);
      return () => document.removeEventListener("mousedown", handleClick);
    }
  }, [alertOpen]);

  return (
    <nav className="fixed top-0 w-full z-50 bg-surface-dim/40 backdrop-blur-xl flex justify-between items-center px-6 py-4">
      <Link href="/" className="flex items-center gap-2">
        <span className="material-symbols-outlined text-primary">waves</span>
        <span className="text-xl font-black text-primary tracking-wide uppercase font-headline">
          The Wind Market
        </span>
      </Link>

      <div className="hidden md:flex items-center gap-8">
        <Link
          href="/"
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "explore"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Explore
        </Link>
        <Link
          href="/"
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "destinations"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Destinations
        </Link>
        <Link
          href="/community"
          className={`font-medium transition-opacity hover:opacity-80 ${
            activeTab === "community"
              ? "text-primary"
              : "text-on-surface-variant"
          }`}
        >
          Community
        </Link>
      </div>

      <div className="flex items-center gap-3">
        <ThemeToggle />
        <button className="p-2 text-on-surface-variant hover:text-primary transition-colors">
          <span className="material-symbols-outlined">search</span>
        </button>

        {/* Alert bell */}
        <div className="relative" ref={popoverRef}>
          <button
            onClick={() => setAlertOpen(!alertOpen)}
            className={`p-2 transition-colors relative ${
              hasAlert ? "text-primary" : "text-on-surface-variant hover:text-primary"
            }`}
          >
            <span className="material-symbols-outlined">
              {hasAlert ? "notifications_active" : "notifications"}
            </span>
            {hasAlert && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-primary rounded-full" />
            )}
          </button>

          {alertOpen && (
            <div className="absolute right-0 top-full mt-2 w-64 glass-card rounded-xl border border-outline-variant/20 shadow-xl p-4 space-y-3">
              <h4 className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant">
                Set Alerts
              </h4>
              <label className="flex items-center gap-3 cursor-pointer group">
                <input
                  type="checkbox"
                  checked={alertWind}
                  onChange={(e) => setAlertWind(e.target.checked)}
                  className="w-4 h-4 rounded border-outline-variant accent-primary"
                />
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-tertiary text-lg">air</span>
                  <span className="text-sm font-medium text-on-surface group-hover:text-primary transition-colors">
                    Best Wind
                  </span>
                </div>
              </label>
              <label className="flex items-center gap-3 cursor-pointer group">
                <input
                  type="checkbox"
                  checked={alertFlight}
                  onChange={(e) => setAlertFlight(e.target.checked)}
                  className="w-4 h-4 rounded border-outline-variant accent-primary"
                />
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-tertiary text-lg">flight</span>
                  <span className="text-sm font-medium text-on-surface group-hover:text-primary transition-colors">
                    Lowest Flight Price
                  </span>
                </div>
              </label>
              {hasAlert && (
                <p className="text-[10px] text-on-surface-variant pt-1 border-t border-outline-variant/15">
                  We&apos;ll notify you when conditions match.
                </p>
              )}
            </div>
          )}
        </div>

        <Link
          href="/profile"
          className={`p-2 transition-colors ${
            activeTab === "profile"
              ? "text-primary"
              : "text-on-surface-variant hover:text-primary"
          }`}
          aria-label="Profile"
        >
          <span className="material-symbols-outlined">account_circle</span>
        </Link>
      </div>
    </nav>
  );
}
