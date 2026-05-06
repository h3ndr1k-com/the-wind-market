"use client";

import { useState } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { CommunityHero } from "@/components/community/community-hero";
import { ActivityFeed } from "@/components/community/activity-feed";
import { SpotReviews } from "@/components/community/spot-reviews";
import { UserProfiles } from "@/components/community/user-profiles";

type SectionTab = "feed" | "reviews" | "riders";

export function CommunityClient() {
  const [activeTab, setActiveTab] = useState<SectionTab>("feed");

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="community" />

      <main className="pt-24 pb-32 flex-1">
        <CommunityHero activeTab={activeTab} onTabChange={setActiveTab} />

        {/* Mobile: show active tab only */}
        <div className="md:hidden px-6">
          {activeTab === "feed" && <ActivityFeed />}
          {activeTab === "reviews" && <SpotReviews />}
          {activeTab === "riders" && <UserProfiles />}
        </div>

        {/* Desktop: two-column layout */}
        <div className="hidden md:grid md:grid-cols-5 gap-8 px-6 md:px-12">
          <div className="col-span-3">
            {activeTab === "feed" && <ActivityFeed />}
            {activeTab === "reviews" && <SpotReviews />}
            {activeTab === "riders" && <UserProfiles />}
          </div>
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
        </div>
      </main>

      <Footer />
      <BottomNav />
    </div>
  );
}
