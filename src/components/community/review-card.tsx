"use client";

import Link from "next/link";
import { SpotReview } from "@/types";
import { getUserById } from "@/lib/community-data";
import { KITE_SPOTS } from "@/lib/spots-data";
import { UserAvatar } from "./user-avatar";
import { StarRating } from "./star-rating";

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });
}

const SKILL_COLORS: Record<string, string> = {
  beginner: "bg-emerald-500/15 text-emerald-400",
  intermediate: "bg-sky-500/15 text-sky-400",
  advanced: "bg-red-500/15 text-red-400",
};

const CONDITION_COLORS: Record<string, string> = {
  flat: "bg-teal-500/15 text-teal-400",
  wave: "bg-blue-500/15 text-blue-400",
  chop: "bg-amber-500/15 text-amber-400",
};

interface ReviewCardProps {
  review: SpotReview;
  showSpotName?: boolean;
}

export function ReviewCard({ review, showSpotName = true }: ReviewCardProps) {
  const user = getUserById(review.userId);
  const spot = KITE_SPOTS.find((s) => s.id === review.spotId);

  if (!user || !spot) return null;

  return (
    <div className="glass-card rounded-2xl p-5 hover:bg-surface-container-high/30 transition-all duration-300">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-3">
          <UserAvatar name={user.name} size="md" />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-medium text-sm text-on-surface">
                {user.name}
              </span>
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${SKILL_COLORS[user.skillLevel]}`}
              >
                {user.skillLevel}
              </span>
            </div>
            <span className="text-[11px] text-on-surface-variant/60">
              {formatDate(review.visitDate)}
            </span>
          </div>
        </div>
        <StarRating rating={review.rating} size="md" />
      </div>

      {/* Spot link */}
      {showSpotName && (
        <Link
          href={`/spots/${spot.id}`}
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline mb-3"
        >
          <span className="material-symbols-outlined text-[14px]">location_on</span>
          {spot.name}, {spot.country}
        </Link>
      )}

      {/* Review content */}
      <h4 className="font-bold text-on-surface mb-2">{review.title}</h4>
      <p className="text-sm text-on-surface-variant leading-relaxed mb-4">
        {review.body}
      </p>

      {/* Conditions tags */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-1.5 text-[11px] text-on-surface-variant bg-surface-container rounded-full px-2.5 py-1">
          <span className="material-symbols-outlined text-[14px] text-primary">air</span>
          {review.windConditions.avgWindKts} kts avg · {review.windConditions.direction}
          {review.windConditions.gusty && " · Gusty"}
        </div>
        <span
          className={`text-[11px] font-medium px-2.5 py-1 rounded-full ${CONDITION_COLORS[review.waterCondition]}`}
        >
          {review.waterCondition.charAt(0).toUpperCase() + review.waterCondition.slice(1)}
        </span>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between pt-3 border-t border-outline-variant/10">
        <button className="flex items-center gap-1.5 text-xs text-on-surface-variant/60 hover:text-primary transition-colors group">
          <span className="material-symbols-outlined text-[16px] group-hover:text-primary">
            thumb_up
          </span>
          Helpful ({review.helpful})
        </button>
        <button className="flex items-center gap-1.5 text-xs text-on-surface-variant/60 hover:text-primary transition-colors">
          <span className="material-symbols-outlined text-[16px]">share</span>
          Share
        </button>
      </div>
    </div>
  );
}
