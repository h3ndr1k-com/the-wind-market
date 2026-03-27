"use client";

interface StarRatingProps {
  score: number; // 0-5
  size?: "sm" | "md";
  showNumeric?: boolean;
}

export function StarRating({ score, size = "sm", showNumeric = false }: StarRatingProps) {
  const clamped = Math.max(0, Math.min(5, score));
  const rounded = Math.round(clamped * 2) / 2; // round to nearest 0.5
  const full = Math.floor(rounded);
  const hasHalf = rounded - full >= 0.5;

  const iconSize = size === "sm" ? "text-[14px]" : "text-[20px]";
  const numericSize = size === "sm" ? "text-[10px]" : "text-xs";

  const stars = [];

  for (let i = 0; i < full; i++) {
    stars.push(
      <span
        key={`full-${i}`}
        className={`material-symbols-outlined ${iconSize} text-tertiary`}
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
        className={`material-symbols-outlined ${iconSize} text-tertiary`}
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
        className={`material-symbols-outlined ${iconSize} text-outline-variant/40`}
      >
        star
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <div className="flex">{stars}</div>
      {showNumeric && (
        <span className={`${numericSize} text-on-surface-variant font-medium`}>
          {clamped.toFixed(1)}
        </span>
      )}
    </div>
  );
}
