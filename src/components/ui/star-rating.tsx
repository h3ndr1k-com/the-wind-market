"use client";

import type { CSSProperties } from "react";

interface StarRatingProps {
  score: number; // 0-5
  size?: "xs" | "sm" | "md";
  showNumeric?: boolean;
  /** One star + number. For tight badges (trending photo overlay). */
  compact?: boolean;
}

// xs renders icons + numeric at the SAME pixel size for tight badges where
// the star glyph should feel balanced with the number rather than dominate it.
// xs also adds a soft glow to filled stars so the rating pops at small sizes.
const SIZE_TOKENS = {
  xs: {
    icon: "text-[12px]",
    iconPx: 12,
    numeric: "text-[12px]",
    glow: true,
  },
  sm: {
    icon: "text-[14px]",
    iconPx: 14,
    numeric: "text-[10px]",
    glow: false,
  },
  md: {
    // Smaller on mobile so the 3-up deal card stops feeling crammed;
    // scales back up at sm: for tablet/desktop where there's room.
    icon: "text-[12px] sm:text-[20px]",
    iconPx: 12,
    numeric: "text-[10px] sm:text-xs",
    glow: false,
  },
} as const;

export function StarRating({
  score,
  size = "sm",
  showNumeric = false,
  compact = false,
}: StarRatingProps) {
  const clamped = Math.max(0, Math.min(5, score));
  // Stars snap to the nearest half; 4.5 renders 4 filled + 1 half-filled glyph.
  const rounded = Math.round(clamped * 2) / 2;
  const full = Math.floor(rounded);
  const hasHalf = rounded % 1 !== 0;

  const tokens = SIZE_TOKENS[size];
  // Inline fontSize beats the Material Symbols stylesheet (24px), so xs
  // actually shrinks instead of overflowing tight cards.
  const iconStyle = (fill: boolean): CSSProperties => ({
    // xs (and compact) must set fontSize inline — Material Symbols CSS is 24px
    // and wins over text-[12px], which overflowed the 148px trending cards.
    ...((size === "xs" || compact) ? { fontSize: tokens.iconPx } : {}),
    ...(fill ? { fontVariationSettings: "'FILL' 1" } : {}),
  });
  const filledStarClass = tokens.glow
    ? `material-symbols-outlined ${tokens.icon} text-primary drop-shadow-[0_0_4px_rgba(94,92,230,0.55)]`
    : `material-symbols-outlined ${tokens.icon} text-primary`;

  if (compact) {
    return (
      <div
        className="flex items-center gap-0.5"
        aria-label={`${clamped.toFixed(1)} out of 5 stars`}
      >
        <span className={filledStarClass} style={iconStyle(true)}>
          star
        </span>
        <span className={`${tokens.numeric} text-on-surface font-semibold tabular-nums`}>
          {clamped.toFixed(1)}
        </span>
      </div>
    );
  }

  const stars = [];

  for (let i = 0; i < full; i++) {
    stars.push(
      <span
        key={`full-${i}`}
        className={filledStarClass}
        style={iconStyle(true)}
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
        style={iconStyle(true)}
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
        style={iconStyle(false)}
      >
        star
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <div className="flex">{stars}</div>
      {showNumeric && (
        <span className={`${tokens.numeric} text-on-surface font-semibold`}>
          {clamped.toFixed(1)}
        </span>
      )}
    </div>
  );
}
