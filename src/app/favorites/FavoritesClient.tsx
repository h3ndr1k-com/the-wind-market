"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { useProfile } from "@/hooks/useProfile";
import { KITE_SPOTS } from "@/lib/spots-data";
import { getSpotImage } from "@/lib/spot-images";
import { favoritesView } from "./favorites-view";
import { getSpotById } from "@/lib/spots-db";

/** If profile hydration stalls past this, stop the infinite Favorites skeleton. */
const FAVORITES_MOUNT_TIMEOUT_MS = 10_000;

export function FavoritesClient() {
  const { profile, mounted } = useProfile();
  // Set only from the timeout callback (async) — never sync-reset in the
  // effect. While `mounted` is true the UI ignores this flag anyway.
  const [mountTimedOut, setMountTimedOut] = useState(false);

  useEffect(() => {
    if (mounted) return;
    const t = setTimeout(() => setMountTimedOut(true), FAVORITES_MOUNT_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [mounted]);

  const journal = useMemo(() => {
    return [...profile.favoriteSpots].sort((a, b) => {
      return (b.visitedAt ?? "").localeCompare(a.visitedAt ?? "");
    });
  }, [profile.favoriteSpots]);
  const view = favoritesView(mounted, mountTimedOut, journal.length);

  return (
    // Sticky-footer flex column — without min-h-screen + flex-1 on <main>,
    // a short journal leaves the footer floating mid-viewport with empty
    // space below it.
    <div className="min-h-screen flex flex-col">
      <TopNav activeTab="favorites" />

      <main className="flex-1 pt-24 pb-32 px-6 md:px-12 w-full">
        <div className="mb-8 max-w-7xl mx-auto">
          <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface mb-2">
            Your Favorites
          </h1>
          <p className="text-sm text-on-surface-variant/70 max-w-xl">
            A journal of every spot you&apos;ve added to your profile — what you
            rode, when, and what made it stick.
          </p>
        </div>

        <div className="max-w-7xl mx-auto w-full">
          {view === "timeout" ? (
            <div className="max-w-xl glass-card rounded-2xl p-10 text-center mx-auto">
              <h2 className="text-xl font-headline font-bold text-on-surface mb-2">
                Favorites took too long to load
              </h2>
              <p className="text-sm text-on-surface-variant/70 mb-6">
                Your profile session didn&apos;t finish loading. Refresh the page
                or open Profile and try again.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-6 py-2.5 text-sm font-bold uppercase tracking-widest hover:bg-primary/90 transition-colors"
                >
                  Refresh
                </button>
                <Link
                  href="/profile"
                  className="inline-flex items-center gap-2 rounded-full border border-outline-variant/40 px-6 py-2.5 text-sm font-bold uppercase tracking-widest text-on-surface hover:bg-surface-container-high transition-colors"
                >
                  Go to Profile
                </Link>
              </div>
            </div>
          ) : view === "skeleton" ? (
            <div className="space-y-6 w-full">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[250px] bg-surface-container/50 rounded-2xl animate-pulse w-full"
                />
              ))}
            </div>
          ) : view === "empty" ? (
            <div className="max-w-xl glass-card rounded-2xl p-10 text-center mx-auto">
              <span className="material-symbols-outlined text-5xl text-on-surface-variant/40 mb-3">
                waves
              </span>
              <h2 className="text-xl font-headline font-bold text-on-surface mb-2">
                No favorites yet
              </h2>
              <p className="text-sm text-on-surface-variant/70 mb-6">
                Head to your profile to log the first spot you&apos;ve kited. As
                you ride more, this page fills up with your kite story.
              </p>
              <Link
                href="/profile"
                className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-6 py-2.5 text-sm font-bold uppercase tracking-widest hover:bg-primary/90 transition-colors"
              >
                <span className="material-symbols-outlined text-base">
                  add_circle
                </span>
                Add a spot on your profile
              </Link>
            </div>
          ) : (
            <ul className="space-y-6 w-full">
              {journal.map((fav, idx) => (
                <li key={`${fav.city}-${fav.country}-${idx}`} className="w-full">
                  <FavoriteCard fav={fav} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>

      <Footer />
      <BottomNav />
    </div>
  );
}

// One favorite entry. Renders as a Link to /spots/{spotId} when the
// favorite has a spotId (i.e. it points at a curated spot in the
// catalogue); otherwise renders as a Link to Google Maps.
function FavoriteCard({ fav }: { fav: ReturnType<typeof useProfile>["profile"]["favoriteSpots"][number] }) {
  const spot = getSpotById(fav.spotId) ?? KITE_SPOTS.find(s => 
    s.name.toLowerCase() === fav.city.toLowerCase() || 
    s.locationSlug === fav.city.toLowerCase().replace(/\s+/g, '-')
  );
  
  const targetId = spot?.id || fav.spotId || fav.city.toLowerCase().replace(/\s+/g, '-');
  // getSpotImage keys by spot.id now (one photo per spot, not per location).
  // Falls back to the favorite's city slug only when we couldn't match a spot.
  const imageUrl = getSpotImage(spot?.id || targetId);

  const inner = (
    <div className="relative min-h-[250px] flex flex-col justify-end p-6 md:p-8 z-10 w-full">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-3 w-full">
        <div className="min-w-0 flex-1">
          {fav.country && (
            <p className="text-sm md:text-base text-white/90 drop-shadow-md font-bold uppercase tracking-widest mb-1">
              {fav.country}
            </p>
          )}
          <h2 className="text-3xl md:text-5xl font-headline font-bold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)] truncate">
            {fav.city}
          </h2>
        </div>
        <div className="flex flex-col sm:items-end gap-2 shrink-0">
          <div className="flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <span
                key={n}
                className={`text-xl drop-shadow-md ${
                  n <= fav.rating
                    ? "text-primary"
                    : "text-white/30"
                }`}
                aria-hidden
              >
                ★
              </span>
            ))}
          </div>
          {fav.visitedAt && (
            <p className="text-xs md:text-sm text-white/90 drop-shadow-md font-medium uppercase tracking-widest">
              {formatDate(fav.visitedAt)}
            </p>
          )}
        </div>
      </div>
      {fav.note && (
        <p className="text-sm md:text-base text-white drop-shadow-md whitespace-pre-line mt-4 bg-black/40 p-4 rounded-xl backdrop-blur-md border border-white/10 max-w-3xl">
          {fav.note}
        </p>
      )}
    </div>
  );

  const wrapperClass = "spotlight-hover group block relative rounded-3xl overflow-hidden transition-all duration-300 hover:ring-2 hover:ring-primary/50 hover:shadow-xl hover:shadow-primary/10 active:scale-[0.99] w-full bg-surface-container";

  return (
    <Link href={`/spots/${targetId}`} className={wrapperClass}>
      <Image
        src={imageUrl}
        alt={fav.city}
        fill
        sizes="100vw"
        className="object-cover transition-transform duration-700 group-hover:scale-105"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
      {inner}
    </Link>
  );
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}
