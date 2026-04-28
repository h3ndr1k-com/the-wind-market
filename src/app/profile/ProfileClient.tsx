"use client";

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

export function ProfileClient() {
  const { profile, setProfile, resetProfile, saveNow, mounted, savedAt } = useProfile();
  const recentlySaved =
    savedAt != null && Date.now() - savedAt < 2500;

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

            <div className="flex justify-between items-center pt-2 gap-3">
              <button
                onClick={() => {
                  if (confirm("Reset all profile data? This can't be undone.")) {
                    resetProfile();
                  }
                }}
                className="text-xs text-on-surface-variant/60 hover:text-error transition-colors"
              >
                Reset profile
              </button>
              <button
                onClick={saveNow}
                className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-6 py-2.5 text-sm font-bold uppercase tracking-widest shadow-lg hover:bg-primary/90 transition-colors"
              >
                <span className="material-symbols-outlined text-base">save</span>
                Save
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
