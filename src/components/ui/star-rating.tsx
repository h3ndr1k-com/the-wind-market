"use client";

import { formatWindScoreDisplay } from "@/lib/format-wind-score";

interface StarRatingProps {
  score: number; // 0-5
  size?: "xs" | "sm" | "md" | "fluid";
  showNumeric?: boolean;
}

// xs renders icons + numeric at the SAME pixel size for tight badges where
// the star glyph should feel balanced with the number rather than dominate it.
// xs also adds a soft glow to filled stars so the rating pops at small sizes.
// fluid inherits --spot-card-icon-size from the deal-zone container so the
// three boxes share one clamp() scale instead of wrapping at narrow widths.
const SIZE_TOKENS = {
  xs: {
    icon: "text-[12px]",
    numeric: "text-[12px]",
    glow: true,
    row: "flex",
  },
  sm: {
    icon: "text-[14px]",
    numeric: "text-[10px]",
    glow: false,
    row: "flex",
  },
  md: {
    // Smaller on mobile so the 3-up deal card stops feeling crammed;
    // scales back up at sm: for tablet/desktop where there's room.
    icon: "text-[12px] sm:text-[20px]",
    numeric: "text-[10px] sm:text-xs",
    glow: false,
    row: "flex",
  },
  fluid: {
    icon: "deal-glyph",
    numeric: "deal-zone-metric-suffix",
    glow: false,
    row: "deal-glyph-row",
  },
} as const;

export function StarRating({ score, size = "sm", showNumeric = false }: StarRatingProps) {
  const clamped = Math.max(0, Math.min(5, score));
  // Stars snap to the nearest half; 4.5 renders 4 filled + 1 half-filled glyph.
  const rounded = Math.round(clamped * 2) / 2;
  const full = Math.floor(rounded);
  const hasHalf = rounded % 1 !== 0;

  const tokens = SIZE_TOKENS[size];
  const filledStarClass = tokens.glow
    ? `material-symbols-outlined ${tokens.icon} text-primary drop-shadow-[0_0_4px_rgba(94,92,230,0.55)]`
    : `material-symbols-outlined ${tokens.icon} text-primary`;

  const stars = [];

  for (let i = 0; i < full; i++) {
    stars.push(
      <span
        key={`full-${i}`}
        className={filledStarClass}
        style={{ fontVariationSettings: "'FILL' 1" }}
      >
        star
      </span>
    );
  }

  if (hasHalf) {
    stars.push(
      <span
        key="half"
        className={filledStarClass}
        style={{ fontVariationSettings: "'FILL' 1" }}
      >
        star_half
      </span>
    );
  }

  while (stars.length < 5) {
    stars.push(
      <span
        key={`empty-${stars.length}`}
        className={`material-symbols-outlined ${tokens.icon} text-on-surface-variant/40`}
      >
        star
      </span>
    );
  }

  return (
    <div
      className={
        size === "fluid" && !showNumeric
          ? "contents"
          : "flex items-center gap-1 flex-nowrap shrink-0"
      }
    >
      <div className={tokens.row}>{stars}</div>
      {showNumeric && (
        <span className={`${tokens.numeric} text-on-surface font-semibold`}>
          {formatWindScoreDisplay(clamped)}
        </span>
      )}
    </div>
  );
}
