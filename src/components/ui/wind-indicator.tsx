"use client";

import { windQualityColor } from "@/lib/utils";

interface WindIndicatorProps {
  directionDeg: number;
  speedKts: number;
  size?: "sm" | "md" | "lg";
}

const SIZES = {
  sm: "w-6 h-6",
  md: "w-8 h-8",
  lg: "w-10 h-10",
};

export function WindIndicator({ directionDeg, speedKts, size = "md" }: WindIndicatorProps) {
  const colorClass = windQualityColor(speedKts);

  return (
    <div
      className={`${SIZES[size]} flex items-center justify-center`}
      title={`${directionDeg}° at ${speedKts} kts`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`w-full h-full ${colorClass}`}
        style={{ transform: `rotate(${directionDeg}deg)` }}
      >
        <path
          d="M12 2L6 14h12L12 2z"
          fill="currentColor"
          opacity={0.9}
        />
        <path
          d="M12 22V14"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
