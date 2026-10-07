"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { KITE_SPOTS } from "@/lib/spots-data";
import { useProfile } from "@/hooks/useProfile";
import { useStartConversation } from "@/hooks/useStartConversation";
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
  const { user: me, mounted } = useProfile();
  const startConversation = useStartConversation();
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const isSelf = me?.id === user.userId;

  async function onMessage(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!mounted) return;
    if (!me) {
      router.push(`/login?next=${encodeURIComponent("/community")}`);
      return;
    }
    setStarting(true);
    setStartError(null);
    try {
      const { conversationId, emailSent, emailError } = await startConversation(user.userId);
      if (emailSent === false && emailError !== "notify_rate_limited") {
        try {
          const notice =
            emailError === "recipient_email_missing"
              ? "Request sent — we couldn't find their email. Ask them to open Chat in the app."
              : emailError === "RESEND_FROM_TEST_DOMAIN"
                ? "Request sent — outgoing email is still on Resend's test sender, so only the account owner can receive it. Ask them to open Chat to accept."
                : "Request sent — we couldn't email them. Ask them to open Chat to accept.";
          sessionStorage.setItem("messageRequestEmailNotice", notice);
        } catch {
          // ignore quota / private mode
        }
      }
      router.push(`/messages/${conversationId}`);
    } catch (err) {
      const code = err instanceof Error ? err.message : "failed_to_start";
      setStartError(code);
      setStarting(false);
    }
  }

  return (
    <div className="glass-card rounded-2xl p-5 hover:bg-surface-container-high/30 transition-all duration-300">
      <Link href={`/riders/${user.userId}`} className="block">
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
                ) : null,
              )}
            </div>
          </div>
        )}
      </Link>

      {!isSelf && (
        <div className="mt-4 pt-3 border-t border-outline-variant/10">
          <button
            type="button"
            onClick={onMessage}
            disabled={starting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">forum</span>
            {starting ? "Opening…" : "Message"}
          </button>
          {startError && (
            <p className="text-xs text-error mt-2">
              {startError === "rate_limited"
                ? "Slow down a little — try again in a minute."
                : startError === "auth_unconfigured"
                  ? "Messaging isn't available right now (auth isn't configured)."
                  : "Couldn't start the conversation. Try again."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
