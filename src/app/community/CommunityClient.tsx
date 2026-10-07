"use client";

import Link from "next/link";
import { useState } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { CommunityHero } from "@/components/community/community-hero";
import { ActivityFeed } from "@/components/community/activity-feed";
import { SpotReviews } from "@/components/community/spot-reviews";
import { UserProfiles } from "@/components/community/user-profiles";
import { useMinWidth } from "@/hooks/useMinWidth";
import { useProfile } from "@/hooks/useProfile";
import { useConversations } from "@/hooks/useConversations";

type SectionTab = "feed" | "reviews" | "riders";

function SignInBanner() {
  return (
    <div className="px-4 sm:px-6 md:px-12 mb-4">
      <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="material-symbols-outlined text-primary text-xl">login</span>
          <p className="text-xs sm:text-sm text-on-surface">
            Sign in to participate — write reviews, plan trips, and connect with riders.
          </p>
        </div>
        <Link
          href="/login?next=/community"
          className="shrink-0 px-3 py-1.5 rounded-full bg-primary text-on-primary text-xs font-medium hover:bg-primary/90 transition-colors"
        >
          Sign in
        </Link>
      </div>
    </div>
  );
}

export function CommunityClient() {
  const [activeTab, setActiveTab] = useState<SectionTab>("feed");
  const { user, mounted } = useProfile();
  const { conversations, loading: convosLoading } = useConversations();
  const pendingRequests = conversations.filter((c) => c.isRequest);
  // Avoid mounting mobile + desktop trees at once (CSS hide still mounts /
  // fetches). null until hydrated → main column only.
  const isDesktop = useMinWidth(768);

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="community" />

      <main className="pt-24 pb-32 flex-1">
        {mounted && !user && <SignInBanner />}
        {mounted && user && !convosLoading && pendingRequests.length > 0 && (
          <div className="px-4 sm:px-6 md:px-12 mb-4">
            <div className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="material-symbols-outlined text-primary text-xl">forum</span>
                <p className="text-xs sm:text-sm text-on-surface">
                  You have {pendingRequests.length} chat request
                  {pendingRequests.length === 1 ? "" : "s"} — open Chat to accept.
                </p>
              </div>
              <Link
                href="/messages"
                className="shrink-0 px-3 py-1.5 rounded-full bg-primary text-on-primary text-xs font-medium hover:bg-primary/90 transition-colors"
              >
                Open Chat
              </Link>
            </div>
          </div>
        )}
        {/* Wait for auth resolution — `user` is transiently null on load, and
            the banner flashed at every signed-in visitor without `mounted`. */}
        <CommunityHero activeTab={activeTab} onTabChange={setActiveTab} />

        {/* Single fetch path: one main column; sidebar only when desktop. */}
        <div className="px-6 md:px-12">
          <div className={isDesktop ? "grid grid-cols-5 gap-8" : undefined}>
            <div className={isDesktop ? "col-span-3" : undefined}>
              {activeTab === "feed" && <ActivityFeed />}
              {activeTab === "reviews" && <SpotReviews />}
              {activeTab === "riders" && <UserProfiles />}
            </div>
            {isDesktop && (
              <div className="col-span-2 space-y-8">
                {activeTab !== "riders" && (
                  <div>
                    <h3 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
                      Top Riders
                    </h3>
                    <UserProfiles compact />
                  </div>
                )}
                {activeTab !== "feed" && (
                  <div>
                    <h3 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
                      Recent Activity
                    </h3>
                    <ActivityFeed />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      <Footer />
      <BottomNav />
    </div>
  );
}
