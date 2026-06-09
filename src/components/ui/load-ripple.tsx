"use client";

import * as React from "react";

interface LoadRippleProps {
  size?: number;
  message?: string;
  className?: string;
}

export const LoadRipple: React.FC<LoadRippleProps> = ({
  size = 160,
  message,
  className = "",
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-4 ${className}`}
      role="status"
      aria-live="polite"
      aria-label={message || "Loading"}
    >
      <div
        className="relative aspect-square animate-[float_3s_ease-in-out_infinite]"
        style={{ width: size, height: size }}
      >
        <span className="absolute inset-0 rounded-full border border-primary/25 animate-[tornado_2.4s_infinite_ease-in-out] bg-gradient-to-tr from-primary/15 to-primary/5 backdrop-blur-sm z-[94]" />
        <span className="absolute inset-[10%] rounded-full border border-primary/35 animate-[tornado_2.4s_infinite_ease-in-out_0.2s] bg-gradient-to-tr from-primary/20 to-primary/8 backdrop-blur-sm z-[95]" />
        <span className="absolute inset-[20%] rounded-full border border-primary/50 animate-[tornado_2.4s_infinite_ease-in-out_0.4s] bg-gradient-to-tr from-primary/25 to-primary/10 backdrop-blur-sm z-[96]" />
        <span className="absolute inset-[30%] rounded-full border border-primary/65 animate-[tornado_2.4s_infinite_ease-in-out_0.6s] bg-gradient-to-tr from-primary/30 to-primary/12 backdrop-blur-sm z-[97]" />
        <span className="absolute inset-[40%] rounded-full border border-primary/80 animate-[tornado_2.4s_infinite_ease-in-out_0.8s] bg-gradient-to-tr from-primary/40 to-primary/15 backdrop-blur-sm z-[98]" />
        <span className="absolute inset-[46%] rounded-full bg-primary/90 animate-[tornado-eye_1.6s_ease-in-out_infinite] z-[99]" />
      </div>
      {message && (
        <p className="text-sm text-on-surface-variant animate-pulse">
          {message}
        </p>
      )}
    </div>
  );
};
