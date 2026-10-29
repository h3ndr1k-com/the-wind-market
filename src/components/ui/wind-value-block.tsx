"use client";

import { StarRating } from "@/components/ui/star-rating";
import { WindValueScore } from "@/lib/scoring";
import { WIND_VALUE_LABEL } from "@/lib/copy";
import { formatWindScoreDisplay } from "@/lib/format-wind-score";

interface WindValueBlockProps {
  score: WindValueScore;
  variant?: "full" | "compact";
  /**
   * Whether to render the "Wind quality / Flight value" breakdown rows.
   * Defaults to true for backward compat. Pass false on the spot-detail
   * page where flight cost isn't loaded (the "Flight value: —" row was
   * always empty there) — keeps the headline, drops the noise.
   */
  showBreakdown?: boolean;
}

// Full: headline stars + (optional) breakdown rows. Used on spot detail.
// Compact: single stars row + label. Used on cards and the leaderboard.
export function WindValueBlock({
  score,
  variant = "full",
  showBreakdown = true,
}: WindValueBlockProps) {
  if (variant === "compact") {
    return (
      <div className="flex items-center gap-2">
        <StarRating score={score.stars} size="sm" showNumeric />
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          {WIND_VALUE_LABEL}
        </span>
      </div>
    );
  }

  return (
    <div className="bg-surface-container px-4 py-3 md:px-5 rounded-xl border-2 border-white/20 shadow-sm flex flex-col justify-center h-full gap-2">
      <div>
        <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface-variant">
          {WIND_VALUE_LABEL}
        </span>
        <div className="flex items-center gap-2 mt-0.5">
          <StarRating score={score.stars} size="md" />
          <span className="text-2xl font-headline font-bold text-on-surface">
            {formatWindScoreDisplay(score.stars)}
          </span>
        </div>
      </div>

      {showBreakdown && (
        <div className="pt-3 border-t border-outline-variant/20 flex flex-col gap-2">
          <BreakdownRow
            icon="air"
            label="Wind quality"
            stars={score.windQualityStars}
          />
          <BreakdownRow
            icon="flight_takeoff"
            label="Flight value"
            stars={score.flightValueStars}
          />
        </div>
      )}
    </div>
  );
}

function BreakdownRow({
  icon,
  label,
  stars,
}: {
  icon: string;
  label: string;
  stars: number | null;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-2 text-sm text-on-surface-variant">
        <span className="material-symbols-outlined text-sm text-primary">
          {icon}
        </span>
        {label}
      </div>
      {stars === null ? (
        <span className="text-sm text-outline italic">—</span>
      ) : (
        <StarRating score={stars} size="sm" showNumeric />
      )}
    </div>
  );
}
