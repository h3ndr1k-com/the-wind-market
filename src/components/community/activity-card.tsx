"use client";

import Link from "next/link";
import { ActivityFeedItem } from "@/types";
import { getUserById, getReviewById } from "@/lib/community-data";
import { KITE_SPOTS } from "@/lib/spots-data";
import { UserAvatar } from "./user-avatar";
import { StarRating } from "./star-rating";

function getRelativeTime(timestamp: string): string {
  const now = new Date();
  const date = new Date(timestamp);
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const ACTIVITY_ICONS: Record<string, string> = {
  review: "rate_review",
  check_in: "location_on",
  trip_planned: "flight_takeoff",
};

const ACTIVITY_LABELS: Record<string, string> = {
  review: "reviewed",
  check_in: "checked in at",
  trip_planned: "is planning a trip to",
};

interface ActivityCardProps {
  activity: ActivityFeedItem;
}

export function ActivityCard({ activity }: ActivityCardProps) {
  const user = getUserById(activity.userId);
  const spot = KITE_SPOTS.find((s) => s.id === activity.spotId);
  const review = activity.reviewId ? getReviewById(activity.reviewId) : null;

  if (!user || !spot) return null;

  return (
    <div className="glass-card rounded-2xl p-4 hover:bg-surface-container-high/30 transition-all duration-300">
      <div className="flex gap-3">
        <UserAvatar name={user.name} size="md" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-medium text-sm text-on-surface truncate">
                {user.name}
              </span>
              <span className="material-symbols-outlined text-[14px] text-on-surface-variant/60">
                {ACTIVITY_ICONS[activity.type]}
              </span>
            </div>
            <span className="text-[10px] text-on-surface-variant/60 shrink-0">
              {getRelativeTime(activity.timestamp)}
            </span>
          </div>

          <p className="text-xs text-on-surface-variant mb-2">
            {ACTIVITY_LABELS[activity.type]}{" "}
            <Link
              href={`/spots/${spot.id}`}
              className="text-primary font-medium hover:underline"
            >
              {spot.name}
            </Link>
            <span className="text-on-surface-variant/60"> · {spot.country}</span>
          </p>

          {review && (
            <div className="bg-surface-container/60 rounded-xl p-3 mt-2">
              <div className="flex items-center gap-2 mb-1">
                <StarRating rating={review.rating} size="sm" />
                <span className="text-xs font-medium text-on-surface">
                  {review.title}
                </span>
              </div>
              <p className="text-xs text-on-surface-variant line-clamp-2">
                {review.body}
              </p>
            </div>
          )}

          {activity.message && !review && (
            <p className="text-xs text-on-surface-variant/80 italic">
              &ldquo;{activity.message}&rdquo;
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
