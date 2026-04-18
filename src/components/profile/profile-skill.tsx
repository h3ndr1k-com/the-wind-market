"use client";

import { SkillLevel, UserProfile } from "@/types";

const SKILLS: { id: SkillLevel; label: string; desc: string }[] = [
  { id: "beginner", label: "Beginner", desc: "Still learning — water starts and upwind rides" },
  { id: "intermediate", label: "Intermediate", desc: "Comfortable riding, working on jumps & transitions" },
  { id: "advanced", label: "Advanced", desc: "Big air, strapless, waves — confident in strong wind" },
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
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
        {SKILLS.map((s) => {
          const active = profile.skillLevel === s.id;
          return (
            <button
              key={s.id}
              onClick={() => onChange({ skillLevel: s.id })}
              className={`text-left rounded-xl p-4 border transition-all ${
                active
                  ? "bg-primary/10 border-primary/40 text-on-surface"
                  : "bg-surface-container border-outline-variant/20 text-on-surface-variant hover:border-primary/20"
              }`}
            >
              <div className="font-bold text-sm mb-1">{s.label}</div>
              <div className="text-xs text-on-surface-variant/70 leading-relaxed">
                {s.desc}
              </div>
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
