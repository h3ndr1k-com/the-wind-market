"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { UserAvatar } from "@/components/community/user-avatar";
import { ReviewCard } from "@/components/community/review-card";
import { useRider } from "@/hooks/useRider";
import { useProfile } from "@/hooks/useProfile";
import { useStartConversation } from "@/hooks/useStartConversation";
import { KITE_SPOTS } from "@/lib/spots-data";
import type { Trip } from "@/types";

const SKILL_COLORS: Record<string, string> = {
  beginner: "bg-emerald-500/15 text-emerald-400",
  intermediate: "bg-sky-500/15 text-sky-400",
  advanced: "bg-red-500/15 text-red-400",
};

function formatTripDates(start: string, end: string): string {
  const s = new Date(start + "T00:00:00");
  const e = new Date(end + "T00:00:00");
  const sFmt = s.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (start === end) return sFmt;
  const sameMonth =
    s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear();
  const eFmt = sameMonth
    ? e.toLocaleDateString("en-US", { day: "numeric" })
    : e.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${sFmt}–${eFmt}`;
}

function TripRow({ trip, upcoming }: { trip: Trip; upcoming: boolean }) {
  const spot = KITE_SPOTS.find((s) => s.id === trip.spotId);
  return (
    <div className="glass-card rounded-2xl p-4 flex items-center gap-3">
      <span
        className={`material-symbols-outlined text-[20px] ${upcoming ? "text-tertiary" : "text-on-surface-variant/50"}`}
      >
        {upcoming ? "flight_takeoff" : "flag"}
      </span>
      <div className="flex-1 min-w-0">
        {spot ? (
          <Link
            href={`/spots/${spot.id}`}
            className="text-sm font-medium text-primary hover:underline"
          >
            {spot.name}
            <span className="text-on-surface-variant/60 font-normal"> · {spot.country}</span>
          </Link>
        ) : (
          <span className="text-sm font-medium text-on-surface">{trip.spotId}</span>
        )}
        <p className="text-xs text-on-surface-variant/70">
          {formatTripDates(trip.dateStart, trip.dateEnd)}
        </p>
        {trip.note && (
          <p className="text-xs text-on-surface-variant/80 italic mt-1">&ldquo;{trip.note}&rdquo;</p>
        )}
      </div>
    </div>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-4">
      {children}
    </h2>
  );
}

export function RiderProfileClient({ userId }: { userId: string }) {
  const { profile, reviews, trips, loading, error } = useRider(userId);
  const { user, mounted } = useProfile();
  const startConversation = useStartConversation();
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const upcomingTrips = trips.filter((t) => t.dateEnd >= today);
  const pastTrips = trips.filter((t) => t.dateEnd < today);
  const isSelf = user?.id === userId;

  async function onMessage() {
    // `user` is transiently null while auth resolves — same guard as ReviewCard.
    if (!mounted) return;
    if (!user) {
      window.location.href = `/login?next=${encodeURIComponent(`/riders/${userId}`)}`;
      return;
    }
    setStarting(true);
    setStartError(null);
    try {
      const { conversationId, emailSent, emailError } = await startConversation(userId);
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
      setStartError(err instanceof Error ? err.message : "failed_to_start");
      setStarting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="community" />

      <main className="pt-24 pb-32 flex-1 px-6">
        <div className="max-w-3xl mx-auto">
          {loading && (
            <div className="glass-card rounded-2xl p-8 animate-pulse">
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-full bg-surface-container-high" />
                <div className="space-y-2 flex-1">
                  <div className="h-5 w-40 bg-surface-container-high rounded" />
                  <div className="h-3 w-24 bg-surface-container-high rounded" />
                </div>
              </div>
            </div>
          )}

          {!loading && (error || !profile) && (
            <div className="glass-card rounded-2xl p-8 text-center">
              <p className="text-sm text-on-surface-variant">
                {error === "not_found"
                  ? "This rider profile doesn't exist."
                  : "Couldn't load this rider profile."}
              </p>
              <Link
                href="/community"
                className="inline-block mt-4 text-sm text-primary hover:underline"
              >
                Back to community
              </Link>
            </div>
          )}

          {!loading && profile && (
            <>
              {/* Header */}
              <div className="glass-card rounded-2xl p-6 sm:p-8 mb-8">
                <div className="flex items-start gap-4 sm:gap-6">
                  <UserAvatar
                    name={profile.displayName ?? "Rider"}
                    url={profile.avatarUrl ?? undefined}
                    size="xl"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-1">
                      <h1 className="text-xl sm:text-2xl font-bold text-on-surface">
                        {profile.displayName ?? "Rider"}
                      </h1>
                      {profile.skillLevel && (
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${SKILL_COLORS[profile.skillLevel] ?? ""}`}
                        >
                          {profile.skillLevel}
                        </span>
                      )}
                    </div>
                    {profile.homeBase && (
                      <div className="flex items-center gap-1 text-sm text-on-surface-variant/60 mb-2">
                        <span className="material-symbols-outlined text-[16px]">location_on</span>
                        {profile.homeBase}
                      </div>
                    )}
                    <div className="flex items-center gap-4 text-xs text-on-surface-variant">
                      <span>
                        <span className="font-bold text-on-surface">{reviews.length}</span>{" "}
                        review{reviews.length === 1 ? "" : "s"}
                      </span>
                      <span>
                        <span className="font-bold text-on-surface">{upcomingTrips.length}</span>{" "}
                        upcoming trip{upcomingTrips.length === 1 ? "" : "s"}
                      </span>
                    </div>
                  </div>
                </div>

                {profile.bio && (
                  <p className="text-sm text-on-surface-variant leading-relaxed mt-4">
                    {profile.bio}
                  </p>
                )}

                {!isSelf && (
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={onMessage}
                      disabled={starting}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-primary text-on-primary text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[18px]">forum</span>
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

              {/* What they're doing */}
              {upcomingTrips.length > 0 && (
                <section className="mb-8">
                  <SectionHeading>What They&apos;re Doing</SectionHeading>
                  <div className="space-y-3">
                    {upcomingTrips.map((trip) => (
                      <TripRow key={trip.id} trip={trip} upcoming />
                    ))}
                  </div>
                </section>
              )}

              {/* Where they've been */}
              {(reviews.length > 0 || pastTrips.length > 0) && (
                <section className="mb-8">
                  <SectionHeading>Where They&apos;ve Been</SectionHeading>
                  <div className="space-y-3">
                    {pastTrips.map((trip) => (
                      <TripRow key={trip.id} trip={trip} upcoming={false} />
                    ))}
                    {reviews.map((review) => (
                      <ReviewCard key={review.id} review={review} showSpotName />
                    ))}
                  </div>
                </section>
              )}

              {reviews.length === 0 && trips.length === 0 && (
                <div className="glass-card rounded-2xl p-8 text-center">
                  <p className="text-sm text-on-surface-variant">
                    No public activity yet — {profile.displayName ?? "this rider"} hasn&apos;t
                    shared any trips or reviews.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <Footer />
      <BottomNav />
    </div>
  );
}
