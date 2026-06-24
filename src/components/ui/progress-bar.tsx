"use client";

import * as React from "react";

interface ProgressBarProps {
  // 0–1. Clamped internally. Drives the fill and the announced percentage.
  value: number;
  label?: string;
  showValue?: boolean;
  className?: string;
  // When true, the fill animates via CSS keyframe (0→40%) instead of the
  // value prop — used when the underlying data is a single binary fetch with
  // no intermediate milestones (e.g. wind data). Flip to false once the fetch
  // lands; the CSS transition bridges from wherever the animation paused.
  windLoading?: boolean;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  label,
  showValue = true,
  className = "",
  windLoading = false,
}) => {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);

  return (
    <div
      className={`flex w-full flex-col gap-2 ${className}`}
      role="progressbar"
      aria-valuenow={windLoading ? 0 : pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || "Loading"}
    >
      {(label || showValue) && (
        <div className="flex w-full items-baseline justify-between">
          {label && (
            <span className="text-sm font-medium text-on-surface-variant">
              {label}
            </span>
          )}
          {showValue && (
            <span className="text-sm font-semibold tabular-nums text-on-surface-variant">
              {windLoading ? "—" : `${pct}%`}
            </span>
          )}
        </div>
      )}
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-secondary">
        <div
          className="h-full w-full rounded-full bg-primary transition-[transform] duration-500 ease-out"
          style={
            windLoading
              ? { animation: "progress-wind 12s ease-out forwards" }
              : { transform: `translateX(-${100 - pct}%)` }
          }
        />
      </div>
    </div>
  );
};
