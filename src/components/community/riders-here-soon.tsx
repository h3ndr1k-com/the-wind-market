"use client";

import Link from "next/link";
import { useState } from "react";
import { useSpotTrips } from "@/hooks/useTrips";
import { UserAvatar } from "./user-avatar";

interface RidersHereSoonProps {
  spotId: string;
}

const MAX_AVATARS = 5;

function formatDateRange(start: string, end: string): string {
  const s = new Date(start + "T00:00:00");
  const e = new Date(end + "T00:00:00");
  const sameMonth = s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear();
  const sFmt = s.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (start === end) return sFmt;
  const eFmt = sameMonth
    ? e.toLocaleDateString("en-US", { day: "numeric" })
    : e.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${sFmt}–${eFmt}`;
}

export function RidersHereSoon({ spotId }: RidersHereSoonProps) {
  const { trips, loading } = useSpotTrips(spotId);
  // Trip data here is already public (RLS: visibility='public' only), so the
  // +N overflow just expands the list inline — the old anchor pointed at an
  // id that never existed, and gating public data behind /login helped nobody.
  const [expanded, setExpanded] = useState(false);

  if (loading && trips.length === 0) return null;
  if (trips.length === 0) return null;

  const visible = trips.slice(0, MAX_AVATARS);
  const overflow = Math.max(0, trips.length - visible.length);

  return (
    <section className="rounded-2xl border border-outline-variant/40 bg-surface-container/50 px-4 sm:px-5 py-4">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-tertiary font-bold">
            Crew Inbound
          </p>
          <p className="text-sm font-semibold text-on-surface">
            {trips.length} rider{trips.length === 1 ? "" : "s"} here in the next 90 days
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex -space-x-2">
          {visible.map((trip) => (
            <Link
              key={trip.id}
              href={`/riders/${trip.userId}`}
              className="ring-2 ring-surface rounded-full"
              title={trip.profile?.displayName ?? "Rider"}
            >
              <UserAvatar
                name={trip.profile?.displayName ?? "Rider"}
                url={trip.profile?.avatarUrl ?? undefined}
                size="md"
              />
            </Link>
          ))}
          {overflow > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              aria-expanded={expanded}
              className="w-10 h-10 rounded-full ring-2 ring-surface bg-surface-container-high text-xs font-bold text-on-surface flex items-center justify-center hover:bg-primary/15 hover:text-primary transition-colors"
            >
              {expanded ? "−" : `+${overflow}`}
            </button>
          )}
        </div>
      </div>

      <ul className="mt-3 flex flex-col gap-1 text-xs text-on-surface-variant">
        {(expanded ? trips : visible.slice(0, 3)).map((trip) => (
          <li key={trip.id} className="flex items-center gap-2">
            <Link
              href={`/riders/${trip.userId}`}
              className="font-medium text-on-surface hover:text-primary transition-colors"
            >
              {trip.profile?.displayName ?? "A rider"}
            </Link>
            <span className="text-on-surface-variant/70">
              · {formatDateRange(trip.dateStart, trip.dateEnd)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
