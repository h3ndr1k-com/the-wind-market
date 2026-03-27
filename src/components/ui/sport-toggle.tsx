"use client";

import { useSportMode } from "@/components/providers/sport-mode-provider";

export function SportToggle() {
  const { sportMode, setSportMode } = useSportMode();

  return (
    <div className="flex bg-surface-container-highest/30 p-1 rounded-xl backdrop-blur-sm border border-outline-variant/15 w-fit">
      <button
        onClick={() => setSportMode("kite")}
        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
          sportMode === "kite"
            ? "bg-primary text-on-primary shadow-sm"
            : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest/50"
        }`}
      >
        <span>🪁</span>
        <span>Kite</span>
      </button>
      <button
        onClick={() => setSportMode("wing")}
        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
          sportMode === "wing"
            ? "bg-primary text-on-primary shadow-sm"
            : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest/50"
        }`}
      >
        <span>🪂</span>
        <span>Wing Foil</span>
      </button>
    </div>
  );
}
