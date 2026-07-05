"use client";

import Link from "next/link";
import { KITE_SPOTS } from "@/lib/spots-data";
import type { Rider } from "@/types";
import { UserAvatar } from "./user-avatar";

const SKILL_COLORS: Record<string, string> = {
  beginner: "bg-emerald-500/15 text-emerald-400",
  intermediate: "bg-sky-500/15 text-sky-400",
  advanced: "bg-red-500/15 text-red-400",
};

interface UserCardProps {
  user: Rider;
}

export function UserCard({ user }: UserCardProps) {
  const name = user.displayName ?? "Rider";
  const topSpots = user.recentSpotIds
    .map((id) => KITE_SPOTS.find((s) => s.id === id))
    .filter(Boolean);

  return (
    <Link
      href={`/riders/${user.userId}`}
      className="block glass-card rounded-2xl p-5 hover:bg-surface-container-high/30 transition-all duration-300"
    >
      {/* Header */}
      <div className="flex items-start gap-3 mb-4">
        <UserAvatar name={name} url={user.avatarUrl ?? undefined} size="lg" />
        <div className="min-w-0">
          {/* Wrap, don't truncate: in the 3-col grid the badge squeezed names
              down to a single letter. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-0.5">
            <span className="font-bold text-on-surface">{name}</span>
            {user.skillLevel && (
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${SKILL_COLORS[user.skillLevel] ?? ""}`}
              >
                {user.skillLevel}
              </span>
            )}
          </div>
          {user.homeBase && (
            <div className="flex items-center gap-1 text-xs text-on-surface-variant/60">
              <span className="material-symbols-outlined text-[14px]">location_on</span>
              {user.homeBase}
            </div>
          )}
        </div>
      </div>

      {/* Bio */}
      {user.bio && (
        <p className="text-xs text-on-surface-variant leading-relaxed mb-4 line-clamp-2">
          {user.bio}
        </p>
      )}

      {/* Stats */}
      {(user.reviewCount > 0 || user.upcomingTripCount > 0) && (
        <div className="flex items-center gap-4 mb-4">
          {user.reviewCount > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-primary">rate_review</span>
              <span className="text-xs text-on-surface-variant">
                <span className="font-bold text-on-surface">{user.reviewCount}</span>{" "}
                review{user.reviewCount === 1 ? "" : "s"}
              </span>
            </div>
          )}
          {user.upcomingTripCount > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-tertiary">flight_takeoff</span>
              <span className="text-xs text-on-surface-variant">
                <span className="font-bold text-on-surface">{user.upcomingTripCount}</span>{" "}
                upcoming trip{user.upcomingTripCount === 1 ? "" : "s"}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Recent spots */}
      {topSpots.length > 0 && (
        <div className="pt-3 border-t border-outline-variant/10">
          <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/50 font-bold">
            Recent Spots
          </span>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {topSpots.map((spot) =>
              spot ? (
                <span
                  key={spot.id}
                  className="text-[11px] bg-surface-container rounded-full px-2.5 py-1 text-on-surface-variant"
                >
                  {spot.name}
                </span>
              ) : null
            )}
          </div>
        </div>
      )}
    </Link>
  );
}
