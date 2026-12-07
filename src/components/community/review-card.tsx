"use client";

import { useRouter } from "next/navigation";

import Link from "next/link";
import { useState } from "react";
import { Review } from "@/types";
import { KITE_SPOTS } from "@/lib/spots-data";
import { UserAvatar } from "./user-avatar";
import { StarRating } from "./star-rating";
import { useVoteReview } from "@/hooks/useReviews";
import { useProfile } from "@/hooks/useProfile";
import { spotPlaceLabel } from "@/lib/spot-label";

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
  review: Review;
  showSpotName?: boolean;
}

export function ReviewCard({ review, showSpotName = true }: ReviewCardProps) {
  const spot = KITE_SPOTS.find((s) => s.id === review.spotId);
  const { user, mounted } = useProfile();
  const router = useRouter();
  const voteReview = useVoteReview();
  const [voting, setVoting] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);

  const displayName = review.profile?.displayName ?? "Anonymous rider";
  const skill = review.profile?.skillLevel;
  const avatarUrl = review.profile?.avatarUrl ?? undefined;

  async function onHelpful() {
    // `user` is transiently null while auth resolves — don't bounce a
    // signed-in user to /login for tapping too early.
    if (!mounted) return;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    setVoting(true);
    setVoteError(null);
    try {
      await voteReview(review);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "vote_failed";
      setVoteError(msg === "already_voted" ? "Already voted" : msg);
    } finally {
      setVoting(false);
    }
  }

  return (
    <div className="glass-card rounded-2xl p-5 hover:bg-surface-container-high/30 transition-all duration-300">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-3">
          <Link href={`/riders/${review.userId}`} className="shrink-0">
            <UserAvatar name={displayName} url={avatarUrl} size="md" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <Link
                href={`/riders/${review.userId}`}
                className="font-medium text-sm text-on-surface hover:text-primary transition-colors"
              >
                {displayName}
              </Link>
              {skill && (
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${SKILL_COLORS[skill]}`}
                >
                  {skill}
                </span>
              )}
            </div>
            <span className="text-[11px] text-on-surface-variant/60">
              {formatDate(review.visitDate)}
            </span>
          </div>
        </div>
        <StarRating rating={review.rating} size="md" />
      </div>

      {showSpotName && spot && (
        <Link
          href={`/spots/${spot.id}`}
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline mb-3"
        >
          <span className="material-symbols-outlined text-[14px]">location_on</span>
          {spotPlaceLabel(spot.name, spot.country)}
        </Link>
      )}

      <h4 className="font-bold text-on-surface mb-2">{review.title}</h4>
      <p className="text-sm text-on-surface-variant leading-relaxed mb-4">
        {review.body}
      </p>

      {(review.avgWindKts != null || review.windDirection || review.waterCondition) && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {(review.avgWindKts != null || review.windDirection) && (
            <div className="flex items-center gap-1.5 text-[11px] text-on-surface-variant bg-surface-container rounded-full px-2.5 py-1">
              <span className="material-symbols-outlined text-[14px] text-primary">air</span>
              {review.avgWindKts != null && `${Math.round(review.avgWindKts)} kts avg`}
              {review.avgWindKts != null && review.windDirection && " · "}
              {review.windDirection && review.windDirection}
              {review.gusty && " · Gusty"}
            </div>
          )}
          {review.waterCondition && (
            <span
              className={`text-[11px] font-medium px-2.5 py-1 rounded-full ${CONDITION_COLORS[review.waterCondition]}`}
            >
              {review.waterCondition.charAt(0).toUpperCase() + review.waterCondition.slice(1)}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between pt-3 border-t border-outline-variant/10">
        <button
          type="button"
          onClick={onHelpful}
          disabled={voting}
          className="flex items-center gap-1.5 text-xs text-on-surface-variant/60 hover:text-primary transition-colors group disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[16px] group-hover:text-primary">
            thumb_up
          </span>
          Helpful ({review.helpfulCount})
        </button>
        {voteError && (
          <span className="text-[10px] text-on-surface-variant/50">{voteError}</span>
        )}
      </div>
    </div>
  );
}
