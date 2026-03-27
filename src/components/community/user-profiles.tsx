"use client";

import { useState } from "react";
import { MOCK_USERS } from "@/lib/community-data";
import { SkillLevel } from "@/types";
import { UserCard } from "./user-card";

export function UserProfiles() {
  const [filterSkill, setFilterSkill] = useState<SkillLevel | "all">("all");

  const filteredUsers =
    filterSkill === "all"
      ? MOCK_USERS
      : MOCK_USERS.filter((u) => u.skillLevel === filterSkill);

  const SKILL_FILTERS: { id: SkillLevel | "all"; label: string }[] = [
    { id: "all", label: "All Riders" },
    { id: "beginner", label: "Beginner" },
    { id: "intermediate", label: "Intermediate" },
    { id: "advanced", label: "Advanced" },
  ];

  return (
    <section>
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

      {/* User grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredUsers.map((user) => (
          <UserCard key={user.id} user={user} />
        ))}
      </div>

      {filteredUsers.length === 0 && (
        <div className="text-center py-12 text-on-surface-variant/50 text-sm">
          No riders found for this skill level.
        </div>
      )}
    </section>
  );
}
