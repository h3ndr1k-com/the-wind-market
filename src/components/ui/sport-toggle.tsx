"use client";

import { SportMode, useSportMode } from "@/components/providers/sport-mode-provider";
import { KiteIcon, WingIcon, WindsurfIcon } from "@/components/ui/icons";

const OPTIONS: { id: SportMode; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: "kite", label: "Kite", Icon: KiteIcon },
  { id: "wing", label: "Wing", Icon: WingIcon },
  { id: "windsurf", label: "Windsurf", Icon: WindsurfIcon },
];

export function SportToggle() {
  const { sportMode, setSportMode } = useSportMode();

  return (
    <div className="flex bg-surface-container-highest/30 p-1 rounded-xl backdrop-blur-sm border border-outline-variant/15 w-fit">
      {OPTIONS.map(({ id, label, Icon }) => {
        const active = sportMode === id;
        return (
          <button
            key={id}
            onClick={() => setSportMode(id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
              active
                ? "bg-primary text-on-primary shadow-sm"
                : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest/50"
            }`}
          >
            <Icon className="w-5 h-5" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
