"use client";

import * as React from "react";

interface ProgressBarProps {
  // 0–1. Clamped internally. Drives the fill and the announced percentage.
  // Ignored when `indeterminate` is set.
  value?: number;
  // Activity with no measurable progress: renders a sliding segment and omits
  // aria-valuenow/percentage so the bar never claims a made-up number.
  indeterminate?: boolean;
  label?: string;
  showValue?: boolean;
  className?: string;
}

// Determinate progress bar — the fill width reflects real load progress, not a
// timed animation. `transition-all` smooths the discrete jumps between real
// milestones so the bar glides rather than snapping.
export const ProgressBar: React.FC<ProgressBarProps> = ({
  value = 0,
  indeterminate = false,
  label,
  showValue = true,
  className = "",
}) => {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);

  return (
    <div
      className={`flex w-full flex-col gap-2 ${className}`}
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label || "Loading"}
    >
      {(label || (showValue && !indeterminate)) && (
        <div className="flex w-full items-baseline justify-between">
          {label && (
            <span className="text-sm font-medium text-on-surface-variant">
              {label}
            </span>
          )}
          {showValue && !indeterminate && (
            <span className="text-sm font-semibold tabular-nums text-on-surface-variant">
              {pct}%
            </span>
          )}
        </div>
      )}
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-secondary">
        {indeterminate ? (
          <div className="progress-indeterminate absolute inset-y-0 w-2/5 rounded-full bg-primary" />
        ) : (
          <div
            className="h-full w-full rounded-full bg-primary transition-[transform] duration-500 ease-out"
            style={{ transform: `translateX(-${100 - pct}%)` }}
          />
        )}
      </div>
    </div>
  );
};
