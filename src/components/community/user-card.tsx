"use client";

import { CommunityUser } from "@/lib/community-data.mock";
import { KITE_SPOTS } from "@/lib/spots-data";
import { UserAvatar } from "./user-avatar";

const SKILL_COLORS: Record<string, string> = {
  beginner: "bg-emerald-500/15 text-emerald-400",
  intermediate: "bg-sky-500/15 text-sky-400",
  advanced: "bg-red-500/15 text-red-400",
};

interface UserCardProps {
  user: CommunityUser;
}

export function UserCard({ user }: UserCardProps) {
  const topSpots = user.spotsVisited
    .slice(0, 3)
    .map((id) => KITE_SPOTS.find((s) => s.id === id))
    .filter(Boolean);

  return (
    <div className="glass-card rounded-2xl p-5 hover:bg-surface-container-high/30 transition-all duration-300">
      {/* Header */}
      <div className="flex items-start gap-3 mb-4">
        <UserAvatar name={user.name} size="lg" />
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span className="font-bold text-on-surface truncate">{user.name}</span>
            <span
              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${SKILL_COLORS[user.skillLevel]}`}
            >
              {user.skillLevel}
            </span>
          </div>
          <div className="flex items-center gap-1 text-xs text-on-surface-variant/60">
            <span className="material-symbols-outlined text-[14px]">location_on</span>
            {user.homeBase}
          </div>
        </div>
      </div>

      {/* Bio */}
      <p className="text-xs text-on-surface-variant leading-relaxed mb-4 line-clamp-2">
        {user.bio}
      </p>

      {/* Stats */}
      <div className="flex items-center gap-4 mb-4">
        <div className="flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[16px] text-primary">explore</span>
          <span className="text-xs text-on-surface-variant">
            <span className="font-bold text-on-surface">{user.spotsVisited.length}</span> spots
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[16px] text-tertiary">sailing</span>
          <span className="text-xs text-on-surface-variant">
            <span className="font-bold text-on-surface">{user.sessionsCount}</span> sessions
          </span>
        </div>
      </div>

      {/* Top spots */}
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

      {/* Connect button */}
      <button className="w-full mt-4 py-2 rounded-xl border border-primary/30 text-primary text-xs font-medium hover:bg-primary/10 transition-colors">
        Connect
      </button>
    </div>
  );
}
