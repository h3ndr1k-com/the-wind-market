"use client";

import { useMemo, useState } from "react";
import { useRecentTrips } from "@/hooks/useTrips";
import { useRecentReviews } from "@/hooks/useReviews";
import { ActivityCard, type ActivityItem } from "./activity-card";

const INITIAL_COUNT = 8;
const LOAD_MORE_COUNT = 5;

export function ActivityFeed() {
  const { trips, loading: tripsLoading, error: tripsError } = useRecentTrips();
  const { reviews, loading: reviewsLoading, error: reviewsError } = useRecentReviews();
  const [visibleCount, setVisibleCount] = useState(INITIAL_COUNT);

  const merged: ActivityItem[] = useMemo(() => {
    const items: ActivityItem[] = [
      ...trips.map((t) => ({ kind: "trip" as const, trip: t })),
      ...reviews.map((r) => ({ kind: "review" as const, review: r })),
    ];
    items.sort((a, b) => {
      const at = a.kind === "trip" ? a.trip.createdAt : a.review.createdAt;
      const bt = b.kind === "trip" ? b.trip.createdAt : b.review.createdAt;
      return new Date(bt).getTime() - new Date(at).getTime();
    });
    return items;
  }, [trips, reviews]);

  const visible = merged.slice(0, visibleCount);
  const hasMore = visibleCount < merged.length;
  // Paint as soon as either stream has rows — don't wait for both.
  const bothLoading = tripsLoading && reviewsLoading;
  const stillLoading = tripsLoading || reviewsLoading;
  const bothSettled = !tripsLoading && !reviewsLoading;
  // Distinguish "fetch failed" from "genuinely no activity" — swallowing the
  // error rendered the friendly empty state over a broken feed.
  const error = tripsError || reviewsError;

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
          <ActivityCard
            key={item.kind === "trip" ? `t-${item.trip.id}` : `r-${item.review.id}`}
            activity={item}
          />
        ))}
      </div>

      {bothLoading && merged.length === 0 && (
        <div className="text-center py-8 text-on-surface-variant/50 text-sm">
          Loading recent activity...
        </div>
      )}

      {stillLoading && merged.length > 0 && (
        <p className="text-center py-3 text-on-surface-variant/40 text-xs">
          Loading more activity…
        </p>
      )}

      {bothSettled && error && merged.length === 0 && (
        <div className="text-center py-8 text-error text-xs">
          Couldn&apos;t load the feed. Check your connection and try again.
        </div>
      )}

      {bothSettled && !error && merged.length === 0 && (
        <div className="text-center py-12 text-on-surface-variant/50 text-sm">
          No activity yet. Be the first to plan a trip or write a review.
        </div>
      )}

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
