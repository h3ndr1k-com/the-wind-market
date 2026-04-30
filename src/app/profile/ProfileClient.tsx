"use client";

import { useEffect, useState } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { ProfileIdentity } from "@/components/profile/profile-identity";
import { ProfileSkill } from "@/components/profile/profile-skill";
import { ProfileNotifications } from "@/components/profile/profile-notifications";
import { ProfileFavoriteSpots } from "@/components/profile/profile-favorite-spots";
import { ProfileGear } from "@/components/profile/profile-gear";
import { ProfilePreviewCard } from "@/components/profile/profile-preview-card";
import { useProfile } from "@/hooks/useProfile";
import { UserProfile } from "@/types";

const SAVED_INDICATOR_MS = 2500;

export function ProfileClient() {
  const { profile, setProfile, resetProfile, saveNow, mounted, savedAt } = useProfile();
  // Drive the "Saved" pill via state + a timer instead of `Date.now()` in
  // render. Pure-render lint rules forbid time-dependent computation here
  // because each render returns a different value, breaking determinism.
  const [recentlySaved, setRecentlySaved] = useState(false);
  useEffect(() => {
    if (savedAt == null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Showing a transient "Saved" pill for 2.5s after savedAt changes is inherently a time-bound effect; the synchronous setState fires the show, the setTimeout below clears it.
    setRecentlySaved(true);
    const t = setTimeout(() => setRecentlySaved(false), SAVED_INDICATOR_MS);
    return () => clearTimeout(t);
  }, [savedAt]);

  const patch = (update: Partial<UserProfile>) =>
    setProfile((prev) => ({ ...prev, ...update }));

  if (!mounted) {
    return (
      <>
        <TopNav activeTab="profile" />
        <main className="pt-24 pb-32 px-6 md:px-12">
          <div className="h-8 w-48 bg-surface-container/50 rounded animate-pulse mb-6" />
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-32 bg-surface-container/50 rounded-2xl animate-pulse"
              />
            ))}
          </div>
        </main>
        <BottomNav />
      </>
    );
  }

  return (
    <>
      <TopNav activeTab="profile" />

      <main className="pt-24 pb-32">
        <div className="px-6 md:px-12 mb-8">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
            <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface">
              Your Profile
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] uppercase tracking-widest font-bold transition-opacity duration-500 ${
                recentlySaved
                  ? "bg-primary/15 text-primary opacity-100"
                  : "bg-surface-container text-on-surface-variant/70 opacity-80"
              }`}
            >
              <span className="material-symbols-outlined text-sm">
                {recentlySaved ? "check_circle" : "cloud_done"}
              </span>
              {recentlySaved ? "Saved" : "Auto-saves as you type"}
            </span>
          </div>
          <p className="text-sm text-on-surface-variant/70 max-w-xl">
            Set your home base, choose how you want to hear about great wind and
            cheap flights, and build a kite card other riders can find you by.
          </p>
        </div>

        <div className="px-6 md:px-12 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <ProfileIdentity profile={profile} onChange={patch} />
            <ProfileSkill profile={profile} onChange={patch} />
            <ProfileNotifications profile={profile} onChange={patch} />
            <ProfileFavoriteSpots profile={profile} onChange={patch} />
            <ProfileGear profile={profile} onChange={patch} />

            <div className="relative flex items-center justify-center pt-2">
              <button
                onClick={saveNow}
                className="rounded-full bg-primary text-on-primary px-6 py-2.5 text-sm font-bold uppercase tracking-widest shadow-lg hover:bg-primary/90 transition-colors"
              >
                Save
              </button>
              <button
                onClick={() => {
                  if (confirm("Reset all profile data? This can't be undone.")) {
                    resetProfile();
                  }
                }}
                className="absolute right-0 text-xs text-on-surface-variant/60 hover:text-error transition-colors"
              >
                Reset profile
              </button>
            </div>
          </div>

          <aside className="lg:col-span-1 lg:sticky lg:top-24 self-start">
            <ProfilePreviewCard profile={profile} />
          </aside>
        </div>
      </main>

      <Footer />
      <BottomNav />
    </>
  );
}
