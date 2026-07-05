"use client";

import Link from "next/link";
import { Review, Trip } from "@/types";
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

  if (diffMins < 60) return `${Math.max(0, diffMins)}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatTripDates(start: string, end: string): string {
  const s = new Date(start + "T00:00:00");
  const e = new Date(end + "T00:00:00");
  const sFmt = s.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (start === end) return sFmt;
  const sameMonth = s.getUTCMonth() === e.getUTCMonth();
  const eFmt = sameMonth
    ? e.toLocaleDateString("en-US", { day: "numeric" })
    : e.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${sFmt}–${eFmt}`;
}

export type ActivityItem =
  | { kind: "trip"; trip: Trip }
  | { kind: "review"; review: Review };

interface ActivityCardProps {
  activity: ActivityItem;
}

export function ActivityCard({ activity }: ActivityCardProps) {
  if (activity.kind === "trip") {
    const trip = activity.trip;
    const spot = KITE_SPOTS.find((s) => s.id === trip.spotId);
    const name = trip.profile?.displayName ?? "A rider";
    return (
      <div className="glass-card rounded-2xl p-4 hover:bg-surface-container-high/30 transition-all duration-300">
        <div className="flex gap-3">
          <Link href={`/riders/${trip.userId}`} className="shrink-0">
            <UserAvatar name={name} url={trip.profile?.avatarUrl ?? undefined} size="md" />
          </Link>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-2 min-w-0">
                <Link
                  href={`/riders/${trip.userId}`}
                  className="font-medium text-sm text-on-surface truncate hover:text-primary transition-colors"
                >
                  {name}
                </Link>
                <span className="material-symbols-outlined text-[14px] text-on-surface-variant/60">
                  flight_takeoff
                </span>
              </div>
              <span className="text-[10px] text-on-surface-variant/60 shrink-0">
                {getRelativeTime(trip.createdAt)}
              </span>
            </div>

            <p className="text-xs text-on-surface-variant mb-2">
              is planning a trip to{" "}
              {spot ? (
                <Link
                  href={`/spots/${spot.id}`}
                  className="text-primary font-medium hover:underline"
                >
                  {spot.name}
                </Link>
              ) : (
                <span className="text-on-surface font-medium">{trip.spotId}</span>
              )}
              {spot && (
                <span className="text-on-surface-variant/60"> · {spot.country}</span>
              )}
              <span className="text-on-surface-variant/60">
                {" "}· {formatTripDates(trip.dateStart, trip.dateEnd)}
              </span>
            </p>

            {trip.note && (
              <p className="text-xs text-on-surface-variant/80 italic">
                &ldquo;{trip.note}&rdquo;
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const review = activity.review;
  const spot = KITE_SPOTS.find((s) => s.id === review.spotId);
  const name = review.profile?.displayName ?? "A rider";

  return (
    <div className="glass-card rounded-2xl p-4 hover:bg-surface-container-high/30 transition-all duration-300">
      <div className="flex gap-3">
        <Link href={`/riders/${review.userId}`} className="shrink-0">
          <UserAvatar name={name} url={review.profile?.avatarUrl ?? undefined} size="md" />
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2 min-w-0">
              <Link
                href={`/riders/${review.userId}`}
                className="font-medium text-sm text-on-surface truncate hover:text-primary transition-colors"
              >
                {name}
              </Link>
              <span className="material-symbols-outlined text-[14px] text-on-surface-variant/60">
                rate_review
              </span>
            </div>
            <span className="text-[10px] text-on-surface-variant/60 shrink-0">
              {getRelativeTime(review.createdAt)}
            </span>
          </div>

          <p className="text-xs text-on-surface-variant mb-2">
            reviewed{" "}
            {spot ? (
              <Link
                href={`/spots/${spot.id}`}
                className="text-primary font-medium hover:underline"
              >
                {spot.name}
              </Link>
            ) : (
              <span className="text-on-surface font-medium">{review.spotId}</span>
            )}
            {spot && (
              <span className="text-on-surface-variant/60"> · {spot.country}</span>
            )}
          </p>

          <div className="bg-surface-container/60 rounded-xl p-3 mt-2">
            <div className="flex items-center gap-2 mb-1">
              <StarRating rating={review.rating} size="sm" />
              <span className="text-xs font-medium text-on-surface">{review.title}</span>
            </div>
            <p className="text-xs text-on-surface-variant line-clamp-2">{review.body}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
