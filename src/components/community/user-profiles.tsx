"use client";

import { useState } from "react";
import { useRiders } from "@/hooks/useRiders";
import { SkillLevel } from "@/types";
import { UserCard } from "./user-card";

interface UserProfilesProps {
  compact?: boolean;
}

export function UserProfiles({ compact = false }: UserProfilesProps) {
  const [filterSkill, setFilterSkill] = useState<SkillLevel | "all">("all");
  const { riders, loading, error } = useRiders({ compact });

  const filteredUsers =
    filterSkill === "all"
      ? riders
      : riders.filter((u) => u.skillLevel === filterSkill);

  const displayed = compact ? filteredUsers.slice(0, 4) : filteredUsers;

  const SKILL_FILTERS: { id: SkillLevel | "all"; label: string }[] = [
    { id: "all", label: "All Riders" },
    { id: "beginner", label: "Beginner" },
    { id: "intermediate", label: "Intermediate" },
    { id: "advanced", label: "Advanced" },
  ];

  return (
    <section>
      {!compact && (
        <>
          <div className="mb-6">
            <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-1">
              Find Your Crew
            </h2>
            <h3 className="text-xl font-headline font-bold">Kite Riders</h3>
          </div>

          {/* Skill filter */}
          <div className="flex gap-2 mb-6">
            {SKILL_FILTERS.map((filter) => (
              <button
                key={filter.id}
                onClick={() => setFilterSkill(filter.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                  filterSkill === filter.id
                    ? "bg-primary text-on-primary"
                    : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </>
      )}

      {loading && riders.length === 0 && (
        <div
          className={
            compact
              ? "grid grid-cols-1 gap-4"
              : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          }
        >
          {Array.from({ length: compact ? 2 : 3 }).map((_, i) => (
            <div key={i} className="glass-card rounded-2xl p-5 animate-pulse">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-full bg-surface-container" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-24 rounded bg-surface-container" />
                  <div className="h-2 w-16 rounded bg-surface-container" />
                </div>
              </div>
              <div className="h-2 w-full rounded bg-surface-container" />
            </div>
          ))}
        </div>
      )}

      {error && !loading && riders.length === 0 && (
        <div className="text-center py-8 text-error text-xs">
          Couldn&apos;t load riders. Check your connection and try again.
        </div>
      )}

      {/* User grid */}
      <div
        className={
          compact
            ? "grid grid-cols-1 gap-4"
            : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        }
      >
        {displayed.map((user) => (
          <UserCard key={user.userId} user={user} />
        ))}
      </div>

      {!loading && !error && displayed.length === 0 && (
        <div className="text-center py-12 text-on-surface-variant/50 text-sm">
          {filterSkill === "all"
            ? "No riders here yet. Sign in and complete your profile to be the first on the board."
            : "No riders found for this skill level."}
        </div>
      )}
    </section>
  );
}
