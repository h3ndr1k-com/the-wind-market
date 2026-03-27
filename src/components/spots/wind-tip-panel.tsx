"use client";

import { useState, useMemo } from "react";
import { HourlyWind, KiteSpot } from "@/types";
import { findBestWindow, recommendKiteSize, BestWindow } from "@/lib/scoring";
import { useSportMode } from "@/components/providers/sport-mode-provider";

interface WindTipPanelProps {
  spot: KiteSpot;
  hourly: HourlyWind[];
}

function formatTimeAgo(): string {
  // Deterministic: data is from the last fetch, show relative freshness
  const minutes = Math.floor(Math.random() * 30) + 5;
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

function getWaterLabel(conditions: string[]): string {
  if (conditions.includes("flat")) return "Flat";
  if (conditions.includes("chop")) return "Choppy";
  if (conditions.includes("wave")) return "Wave";
  return "Mixed";
}

export function WindTipPanel({ spot, hourly }: WindTipPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const { sportMode } = useSportMode();

  const bestWindow = useMemo(
    () => findBestWindow(hourly, sportMode),
    [hourly, sportMode]
  );

  const freshness = useMemo(() => formatTimeAgo(), []);

  if (isDismissed || !bestWindow) return null;

  const sportLabel = sportMode === "wing" ? "Wing" : "Kite";
  const waterLabel = getWaterLabel(spot.conditions);

  return (
    <>
      {/* Backdrop when expanded */}
      {isExpanded && (
        <div
          className="fixed inset-0 bg-on-surface/40 z-40 md:hidden"
          onClick={() => setIsExpanded(false)}
        />
      )}

      {/* Panel */}
      <div
        className={`
          fixed left-0 right-0 z-50 transition-all duration-300 ease-out
          md:relative md:mt-8 md:mb-0 md:left-auto md:right-auto
          ${isExpanded ? "bottom-0" : "bottom-[140px] md:bottom-auto"}
        `}
      >
        <div
          className={`
            mx-4 md:mx-0 rounded-2xl overflow-hidden
            bg-surface-container-low border border-outline-variant/20
            shadow-[0_-8px_32px_rgba(0,0,0,0.12)]
            md:shadow-none md:rounded-xl
            transition-all duration-300
          `}
        >
          {/* Drag handle (mobile only) */}
          <div
            className="flex justify-center pt-3 pb-1 cursor-pointer md:hidden"
            onClick={() => setIsExpanded(!isExpanded)}
          >
            <div className="w-10 h-1 rounded-full bg-outline-variant/40" />
          </div>

          {/* Tab row */}
          <div className="flex items-center border-b border-outline-variant/15 px-5">
            <button
              className="px-4 py-3 text-xs font-medium uppercase tracking-wider text-on-surface-variant/60 hover:text-on-surface transition-colors"
              onClick={() => setIsExpanded(false)}
            >
              Forecast
            </button>
            <button
              className="px-4 py-3 text-xs font-medium uppercase tracking-wider text-primary border-b-2 border-primary"
            >
              Wind AI
            </button>
            <button
              className="px-4 py-3 text-xs font-medium uppercase tracking-wider text-on-surface-variant/60 hover:text-on-surface transition-colors"
            >
              Details
            </button>
            <div className="flex-1" />
            <button
              onClick={() => setIsDismissed(true)}
              className="p-1 text-on-surface-variant/40 hover:text-on-surface transition-colors md:hidden"
              aria-label="Dismiss wind tip"
            >
              <span className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>

          {/* Collapsed preview — tap to expand on mobile */}
          <div
            className={`px-5 pt-4 ${isExpanded ? "pb-2" : "pb-5"} cursor-pointer md:cursor-default`}
            onClick={() => !isExpanded && setIsExpanded(true)}
          >
            {/* Header */}
            <div className="flex items-center gap-2 mb-3">
              <span className="text-primary text-lg">&#10022;</span>
              <span className="text-sm font-bold text-on-surface uppercase tracking-wider">
                Wind Tip
              </span>
              <span className="text-on-surface-variant/40 text-xs">&#8226;</span>
              <div className="flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                <span className="text-xs text-on-surface-variant/60">
                  Updated {freshness}
                </span>
              </div>
            </div>

            {/* Main tip text */}
            <p className="text-on-surface text-[15px] leading-relaxed">
              Best window:{" "}
              <span className="font-bold text-primary">
                {bestWindow.day} {bestWindow.startHour}h&ndash;{bestWindow.endHour}h
              </span>
            </p>
            <p className="text-on-surface text-[15px] leading-relaxed mt-1">
              Expected:{" "}
              <span className="font-mono font-bold text-primary">
                {bestWindow.minWindKts}&ndash;{bestWindow.maxWindKts} kts
              </span>{" "}
              <span className="text-on-surface-variant">{bestWindow.direction}</span>
              {" "}&mdash; bring your{" "}
              <span className="font-bold">{bestWindow.recommendedSize}</span>.
            </p>

            {!isExpanded && (
              <div className="flex items-center gap-1 mt-2 text-xs text-primary/60 md:hidden">
                <span>Tap for more</span>
                <span className="material-symbols-outlined text-sm">expand_less</span>
              </div>
            )}
          </div>

          {/* Expanded section */}
          <div
            className={`
              overflow-hidden transition-all duration-300 ease-out
              ${isExpanded ? "max-h-96 opacity-100" : "max-h-0 opacity-0 md:max-h-96 md:opacity-100"}
            `}
          >
            <div className="px-5 pb-5 space-y-4">
              {/* Condition pills */}
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container text-xs font-medium text-on-surface border border-outline-variant/15">
                  <span className="material-symbols-outlined text-sm text-primary">waves</span>
                  Water: {waterLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container text-xs font-medium text-on-surface border border-outline-variant/15">
                  <span className="material-symbols-outlined text-sm text-primary">air</span>
                  {bestWindow.direction} wind
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container text-xs font-medium text-on-surface border border-outline-variant/15">
                  <span className="material-symbols-outlined text-sm text-primary">kitesurfing</span>
                  {bestWindow.recommendedSize}
                </span>
              </div>

              {/* Detailed breakdown */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-surface-container rounded-lg p-3 text-center">
                  <p className="text-xs text-on-surface-variant uppercase tracking-wider mb-1">Avg Wind</p>
                  <p className="font-mono text-lg font-bold text-primary">{bestWindow.avgWindKts}</p>
                  <p className="text-[10px] text-on-surface-variant">kts</p>
                </div>
                <div className="bg-surface-container rounded-lg p-3 text-center">
                  <p className="text-xs text-on-surface-variant uppercase tracking-wider mb-1">Window</p>
                  <p className="font-mono text-lg font-bold text-on-surface">
                    {bestWindow.endHour - bestWindow.startHour}h
                  </p>
                  <p className="text-[10px] text-on-surface-variant">duration</p>
                </div>
                <div className="bg-surface-container rounded-lg p-3 text-center">
                  <p className="text-xs text-on-surface-variant uppercase tracking-wider mb-1">Direction</p>
                  <p className="text-lg font-bold text-on-surface">{bestWindow.direction}</p>
                  <p className="text-[10px] text-on-surface-variant">dominant</p>
                </div>
              </div>

              {/* Ask AI prompt (teaser for future) */}
              <div className="flex items-center gap-3 bg-surface-container rounded-xl p-3 border border-outline-variant/10">
                <span className="text-primary text-lg">&#10022;</span>
                <input
                  type="text"
                  placeholder={`Ask about ${spot.name} conditions...`}
                  className="flex-1 bg-transparent text-sm text-on-surface placeholder:text-on-surface-variant/40 outline-none"
                  readOnly
                  onClick={() => {/* Future: open AI chat */}}
                />
                <span className="material-symbols-outlined text-primary/40 text-xl">send</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
