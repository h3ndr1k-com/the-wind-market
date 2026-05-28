"use client";

import { useEffect, useRef, useState } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { ProfileIdentity } from "@/components/profile/profile-identity";
import { ProfileSkill } from "@/components/profile/profile-skill";
import { ProfileNotifications } from "@/components/profile/profile-notifications";
import { ProfileFavoriteSpots } from "@/components/profile/profile-favorite-spots";
import { ProfileGear } from "@/components/profile/profile-gear";
import { ProfilePreferences } from "@/components/profile/profile-preferences";
import { ProfilePreviewCard } from "@/components/profile/profile-preview-card";
import { useProfile } from "@/hooks/useProfile";
import { COMPLETED_KEY } from "@/components/onboarding/onboarding-flow";
import { UserProfile } from "@/types";

const SAVED_INDICATOR_MS = 2500;

export function ProfileClient() {
  // SOURCE OF TRUTH: useProfile is now the only place we resolve the user.
  // It uses /api/profile/load which validates auth via cookies server-side
  // and is independent of the browser supabase client's in-memory session
  // state. useAuth's getSession + onAuthStateChange path is unreliable in
  // Brave/Arc/incognito and stray events can flip user=null after a
  // successful signin. With useProfile.user as the gate, once /api/profile/load
  // succeeds the form renders; if it fails the user genuinely isn't authed.
  const { profile, setProfile, resetProfile, saveNow, mounted, savedAt, notice, clearNotice, user } = useProfile();
  // Drive the "Saved" pill via state + a timer instead of `Date.now()` in
  // render. Pure-render lint rules forbid time-dependent computation here
  // because each render returns a different value, breaking determinism.
  const [recentlySaved, setRecentlySaved] = useState(false);
  const didMarkOnboarding = useRef(false);
  useEffect(() => {
    if (savedAt == null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Showing a transient "Saved" pill for 2.5s after savedAt changes is inherently a time-bound effect; the synchronous setState fires the show, the setTimeout below clears it.
    setRecentlySaved(true);
    const t = setTimeout(() => setRecentlySaved(false), SAVED_INDICATOR_MS);
    // Mark onboarding done the first time the profile is saved from this page.
    if (!didMarkOnboarding.current) {
      didMarkOnboarding.current = true;
      try { localStorage.setItem(COMPLETED_KEY, "true"); } catch {}
    }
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

  // Not signed in — show a focused sign-in CTA instead of an empty editable
  // profile. Without this, an anon user landed on /profile and saw all the
  // fields rendered but no indication they needed to sign in to persist them.
  if (!user) {
    return (
      <>
        <TopNav activeTab="profile" />
        <main className="pt-24 pb-32 px-6 md:px-12 flex items-center justify-center min-h-[60vh]">
          <div className="max-w-md w-full glass-card rounded-2xl p-8 text-center">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-primary/15 mb-4">
              <span className="material-symbols-outlined text-primary text-3xl">account_circle</span>
            </div>
            <h1 className="text-2xl font-bold font-headline text-on-surface mb-2">
              Sign in to see your profile
            </h1>
            <p className="text-sm text-on-surface-variant mb-6">
              Your kite quiver, favorite spots, alerts, and home airport live with your account — accessible from any device by signing in with your email.
            </p>
            <a
              href="/login?from=%2Fprofile"
              className="inline-flex items-center justify-center w-full bg-primary text-on-primary font-semibold rounded-full py-3 transition-opacity hover:opacity-90"
            >
              Sign in
            </a>
            <p className="text-xs text-on-surface-variant/60 mt-4">
              Email and password — or <a href="/welcome" className="underline hover:text-on-surface-variant">create an account</a>.
            </p>
          </div>
        </main>
        <BottomNav />
      </>
    );
  }

  return (
    <>
      <TopNav activeTab="profile" />

      {notice && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[200] flex items-center gap-2 bg-primary text-on-primary text-sm font-medium px-4 py-2.5 rounded-full shadow-lg">
          <span className="material-symbols-outlined text-base">check_circle</span>
          {notice}
          <button onClick={clearNotice} aria-label="Dismiss" className="ml-1 opacity-70 hover:opacity-100">
            <span className="material-symbols-outlined text-sm">close</span>
          </button>
        </div>
      )}

      <main className="pt-24 pb-32">
        <div className="px-6 md:px-12 mb-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface mb-2">
                Your Profile
              </h1>
              <p className="text-sm text-on-surface-variant/70 max-w-xl">
                Set your home base, choose how you want to hear about great wind and
                cheap flights, and build a kite card other riders can find you by.
              </p>
            </div>
            {user && (
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="text-xs text-on-surface-variant/60 truncate max-w-[180px]">{user.email}</span>
                <a
                  href="/auth/signout"
                  className="text-xs text-on-surface-variant hover:text-primary transition-colors"
                >
                  Sign out
                </a>
              </div>
            )}
          </div>
        </div>

        <div className="px-6 md:px-12 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <ProfileIdentity profile={profile} onChange={patch} />
            <ProfilePreferences profile={profile} onChange={patch} />
            <ProfileSkill profile={profile} onChange={patch} />
            <ProfileNotifications profile={profile} onChange={patch} />
            <ProfileFavoriteSpots profile={profile} onChange={patch} />
            <ProfileGear profile={profile} onChange={patch} />

            <div className="relative flex items-center justify-center pt-2">
              <button
                onClick={saveNow}
                aria-live="polite"
                className={`group inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold uppercase tracking-widest shadow-lg transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-xl active:translate-y-0 active:scale-[0.98] active:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                  recentlySaved
                    ? "bg-primary/15 text-primary"
                    : "bg-primary text-on-primary hover:bg-primary/90"
                }`}
              >
                <span className="material-symbols-outlined text-base transition-transform duration-200 group-active:scale-90">
                  {recentlySaved ? "check_circle" : "save"}
                </span>
                {recentlySaved ? "Saved" : "Save"}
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
