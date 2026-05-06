"use client";

import { useState } from "react";
import { getActivityFeed } from "@/lib/community-data";
import { ActivityCard } from "./activity-card";

const INITIAL_COUNT = 8;
const LOAD_MORE_COUNT = 5;

export function ActivityFeed() {
  const allActivity = getActivityFeed();
  const [visibleCount, setVisibleCount] = useState(INITIAL_COUNT);

  const visible = allActivity.slice(0, visibleCount);
  const hasMore = visibleCount < allActivity.length;

  return (
    <section>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-1">
            What&apos;s Happening
          </h2>
          <h3 className="text-xl font-headline font-bold">Activity Feed</h3>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-on-surface-variant/60">
          <span className="w-2 h-2 bg-wind-good rounded-full animate-pulse" />
          Live
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {visible.map((item) => (
          <ActivityCard key={item.id} activity={item} />
        ))}
      </div>

      {hasMore && (
        <button
          onClick={() => setVisibleCount((c) => c + LOAD_MORE_COUNT)}
          className="w-full mt-6 py-3 rounded-xl bg-surface-container-low/60 hover:bg-surface-container-high/60 text-sm font-medium text-primary transition-colors flex items-center justify-center gap-2"
        >
          <span className="material-symbols-outlined text-[18px]">expand_more</span>
          Load more
        </button>
      )}
    </section>
  );
}
