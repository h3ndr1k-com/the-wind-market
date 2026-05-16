"use client";

import { SkillLevel, UserProfile } from "@/types";

const SKILLS: { id: SkillLevel; label: string }[] = [
  { id: "beginner", label: "Beginner" },
  { id: "intermediate", label: "Intermediate" },
  { id: "advanced", label: "Advanced" },
];

interface Props {
  profile: UserProfile;
  onChange: (patch: Partial<UserProfile>) => void;
}

export function ProfileSkill({ profile, onChange }: Props) {
  return (
    <section className="glass-card rounded-2xl p-6">
      <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
        Your Level
      </h2>
      <div className="grid grid-cols-3 gap-2 mb-5">
        {SKILLS.map((s) => {
          const active = profile.skillLevel === s.id;
          return (
            <button
              key={s.id}
              onClick={() => onChange({ skillLevel: s.id })}
              className={`flex items-center justify-center rounded-xl px-3 py-2.5 border text-sm font-bold transition-all ${
                active
                  ? "bg-primary/10 border-primary/40 text-primary"
                  : "bg-surface-container border-outline-variant/20 text-on-surface-variant hover:border-primary/20"
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/60 font-bold">
          Bio — how fellow kiters will see you
        </span>
        <textarea
          value={profile.bio}
          onChange={(e) => onChange({ bio: e.target.value })}
          placeholder="Freestyle addict, always down for a session after work. Chasing flat water in the Med."
          rows={3}
          maxLength={200}
          className="w-full bg-surface-container rounded-xl px-4 py-2.5 text-sm text-on-surface placeholder:text-on-surface-variant/40 border border-outline-variant/20 focus:border-primary/50 focus:outline-none transition-colors resize-none"
        />
        <span className="text-[10px] text-on-surface-variant/50 self-end">
          {profile.bio.length}/200
        </span>
      </label>
    </section>
  );
}
