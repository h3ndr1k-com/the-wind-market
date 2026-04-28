"use client";

import Link from "next/link";
import { useMemo } from "react";
import { TopNav } from "@/components/layout/top-nav";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Footer } from "@/components/layout/footer";
import { useProfile } from "@/hooks/useProfile";

export function FavoritesClient() {
  const { profile, mounted } = useProfile();

  const journal = useMemo(() => {
    return [...profile.favoriteSpots].sort((a, b) => {
      return (b.visitedAt ?? "").localeCompare(a.visitedAt ?? "");
    });
  }, [profile.favoriteSpots]);

  return (
    <>
      <TopNav activeTab="favorites" />

      <main className="pt-24 pb-32 px-6 md:px-12">
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-headline font-black text-on-surface mb-2">
            Your Favorites
          </h1>
          <p className="text-sm text-on-surface-variant/70 max-w-xl">
            A journal of every spot you&apos;ve added to your profile — what you
            rode, when, and what made it stick.
          </p>
        </div>

        {!mounted ? (
          <div className="space-y-4 max-w-3xl">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="h-32 bg-surface-container/50 rounded-2xl animate-pulse"
              />
            ))}
          </div>
        ) : journal.length === 0 ? (
          <div className="max-w-xl glass-card rounded-2xl p-10 text-center">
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
          <ul className="space-y-4 max-w-3xl">
            {journal.map((fav, idx) => (
              <li
                key={`${fav.city}-${fav.country}-${idx}`}
                className="glass-card rounded-2xl p-6"
              >
                <div className="flex items-start justify-between gap-4 mb-3">
                  <div className="min-w-0">
                    <h2 className="text-xl font-headline font-bold text-on-surface truncate">
                      {fav.city}
                    </h2>
                    {fav.country && (
                      <p className="text-sm text-on-surface-variant/70">
                        {fav.country}
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <span
                          key={n}
                          className={`text-lg ${
                            n <= fav.rating
                              ? "text-tertiary"
                              : "text-outline-variant/30"
                          }`}
                          aria-hidden
                        >
                          ★
                        </span>
                      ))}
                    </div>
                    {fav.visitedAt && (
                      <p className="text-[11px] text-on-surface-variant/60 mt-1">
                        {formatDate(fav.visitedAt)}
                      </p>
                    )}
                  </div>
                </div>
                {fav.note && (
                  <p className="text-sm text-on-surface-variant whitespace-pre-line">
                    {fav.note}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>

      <Footer />
      <BottomNav />
    </>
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
