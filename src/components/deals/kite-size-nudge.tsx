"use client";

import { useState } from "react";
import { useProfile } from "@/hooks/useProfile";
import { useSportMode } from "@/components/providers/sport-mode-provider";
import { GearItem } from "@/types";

const DISMISSED_STORAGE_KEY = "kite-app-quiver-nudge-dismissed-v1";

const COMMON_KITE_SIZES = ["7m", "9m", "10m", "11m", "12m", "13m", "14m"];

function readDismissed(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(DISMISSED_STORAGE_KEY) === "1";
}

function writeDismissed() {
  window.localStorage.setItem(DISMISSED_STORAGE_KEY, "1");
}

function makeKiteGearItem(size: string): GearItem {
  return {
    id: crypto.randomUUID(),
    type: "kite",
    brand: "",
    model: "",
    size,
    favorite: false,
  };
}

export function KiteSizeNudge() {
  const { profile, setProfile, mounted } = useProfile();
  const { sportMode } = useSportMode();
  const [dismissed, setDismissed] = useState(() => readDismissed());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState(false);

  if (!mounted) {
    return (
      <div
        className="max-w-6xl mx-auto px-6 md:px-12 mb-6 min-h-[52px]"
        aria-hidden
      />
    );
  }
  if (sportMode !== "kite") return null;
  if (dismissed) return null;
  if (profile.gear.some((g) => g.type === "kite")) return null;

  const toggle = (size: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(size)) next.delete(size);
      else next.add(size);
      return next;
    });
  };

  const save = () => {
    if (selected.size === 0) return;
    const newGear = Array.from(selected).map(makeKiteGearItem);
    setProfile((prev) => ({ ...prev, gear: [...prev.gear, ...newGear] }));
    writeDismissed();
    setDismissed(true);
  };

  const dismiss = () => {
    writeDismissed();
    setDismissed(true);
  };

  if (!expanded) {
    return (
      <div className="max-w-6xl mx-auto px-6 md:px-12 mb-6">
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-surface-container/40 border border-outline-variant/30">
          <div className="flex items-center gap-3 min-w-0">
            <span className="material-symbols-outlined text-primary shrink-0">air</span>
            <p className="text-sm text-on-surface truncate">
              Want better matches? Tell us your kite sizes —{" "}
              <span className="text-on-surface-variant">we&apos;ll tune deals to your quiver.</span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="text-sm font-medium text-primary hover:underline"
            >
              Add sizes
            </button>
            <button
              type="button"
              onClick={dismiss}
              className="p-1 text-on-surface-variant/60 hover:text-on-surface transition"
              aria-label="Dismiss"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-6 md:px-12 mb-6">
      <div className="px-5 py-4 rounded-xl bg-surface-container/40 border border-outline-variant/30">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-on-surface mb-1">
              What kites do you ride?
            </h3>
            <p className="text-xs text-on-surface-variant/80">
              Pick all that apply. We use this to surface spots that match your
              wind range.
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="p-1 text-on-surface-variant/60 hover:text-on-surface transition"
            aria-label="Dismiss"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          {COMMON_KITE_SIZES.map((size) => {
            const isSelected = selected.has(size);
            return (
              <button
                key={size}
                type="button"
                onClick={() => toggle(size)}
                className={`px-3 py-1.5 rounded-full text-sm font-medium border transition ${
                  isSelected
                    ? "bg-primary text-on-primary border-primary"
                    : "bg-surface border-outline-variant/40 text-on-surface hover:border-primary/60"
                }`}
              >
                {size}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-on-surface-variant/60">
            {selected.size === 0
              ? "Tap each size you ride."
              : `${selected.size} kite${selected.size === 1 ? "" : "s"} selected.`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={dismiss}
              className="px-3 py-1.5 rounded-lg text-sm text-on-surface-variant hover:text-on-surface transition"
            >
              Not now
            </button>
            <button
              type="button"
              onClick={save}
              disabled={selected.size === 0}
              className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-sm font-semibold transition hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Save quiver
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
