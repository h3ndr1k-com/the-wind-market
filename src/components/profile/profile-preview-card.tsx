"use client";

import { UserProfile } from "@/types";
import { UserAvatar } from "@/components/community/user-avatar";

const SKILL_COLORS: Record<string, string> = {
  beginner: "bg-emerald-500/15 text-emerald-400",
  intermediate: "bg-sky-500/15 text-sky-400",
  advanced: "bg-red-500/15 text-red-400",
};

export function ProfilePreviewCard({ profile }: { profile: UserProfile }) {
  const topSpots = profile.favoriteSpots.slice(0, 3);

  const favoriteGear = profile.gear.filter((g) => g.favorite).slice(0, 2);
  const displayName = profile.name.trim() || "Set your name";

  return (
    <section>
      <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-3">
        How Others See You
      </h2>
      <div className="glass-card rounded-2xl p-5">
        <div className="flex items-start gap-3 mb-4">
          <UserAvatar name={displayName} url={profile.avatarUrl} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-0.5 flex-wrap">
              <span className="font-bold text-on-surface truncate">{displayName}</span>
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${SKILL_COLORS[profile.skillLevel]}`}
              >
                {profile.skillLevel}
              </span>
            </div>
            {profile.homeBase && (
              <div className="flex items-center gap-1 text-xs text-on-surface-variant/60">
                <span className="material-symbols-outlined text-[14px]">location_on</span>
                {profile.homeBase}
              </div>
            )}
          </div>
        </div>

        {profile.bio ? (
          <p className="text-xs text-on-surface-variant leading-relaxed mb-4 line-clamp-3">
            {profile.bio}
          </p>
        ) : (
          <p className="text-xs text-on-surface-variant/40 italic mb-4">
            Add a bio so others know what you&apos;re about.
          </p>
        )}

        <div className="flex items-center gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-primary">explore</span>
            <span className="text-xs text-on-surface-variant">
              <span className="font-bold text-on-surface">{profile.favoriteSpots.length}</span> spots
            </span>
          </div>
          {favoriteGear.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-tertiary">air</span>
              <span className="text-xs text-on-surface-variant">
                {favoriteGear.map((g) => `${g.brand} ${g.model} ${g.size}`.trim()).join(" · ")}
              </span>
            </div>
          )}
        </div>

        {topSpots.length > 0 && (
          <div className="pt-3 border-t border-outline-variant/10">
            <span className="text-[10px] uppercase tracking-[0.2em] text-on-surface-variant/50 font-bold">
              Recent Spots
            </span>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {topSpots.map((fav, i) => (
                <span
                  key={`${fav.city}-${fav.country}-${i}`}
                  className="text-[11px] bg-surface-container rounded-full px-2.5 py-1 text-on-surface-variant"
                >
                  {fav.city}
                  {fav.country ? (
                    <span className="text-on-surface-variant/50">
                      {" "}
                      · {fav.country}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
