import { TrendingCard } from "@/components/home/trending-spots";
import { calculateWindValueScore, kiteableHoursPct } from "@/lib/scoring";
import type { TrendingEntry } from "@/lib/trending-snapshot";
import { trendingEntriesToRankedSpots } from "@/lib/trending-snapshot";
import { TRENDING_COUNT } from "@/lib/trending-window";

// SSR-only seed for the Trending row. Renders the precomputed snapshot cards
// into the initial HTML so the row is visible on first paint — WITHOUT the
// pricing/currency hooks that the live TrendingSpots pulls in (those chain into
// useSearchParams, which can't run in the static-prerender fallback without its
// own Suspense boundary). No origin/prices on first paint anyway, so the chip
// is hidden (pricingEnabled=false) and this stays a pure, deterministic render.
//
// Once HomeClient hydrates (seeded with the SAME snapshot) it replaces this with
// the interactive TrendingSpots, and live wind refines the ratings in place.
export function TrendingSeedRow({ entries }: { entries: TrendingEntry[] }) {
  // The pool is ≤15; the SSR fallback paints the top-10 by snapshot order
  // (already stars-descending), matching the hydrated row's no-price fallback.
  const seeded = trendingEntriesToRankedSpots(entries).slice(0, TRENDING_COUNT);
  if (seeded.length === 0) return null;

  return (
    <section className="mb-24">
      <div className="px-6 md:px-12 flex justify-between items-end mb-8">
        <div>
          <h2 className="text-xs uppercase tracking-[0.3em] text-tertiary font-bold mb-2">
            Peak Season Wind
          </h2>
          <h3 className="text-3xl font-headline font-bold">Trending Spots</h3>
          <p className="text-sm text-on-surface-variant mt-1">
            The windiest spots this time of year · Add your airport to get prices
          </p>
        </div>
        <div className="flex gap-2">
          <div className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center">
            <span className="material-symbols-outlined">chevron_left</span>
          </div>
          <div className="w-10 h-10 rounded-full border border-outline-variant/20 flex items-center justify-center">
            <span className="material-symbols-outlined">chevron_right</span>
          </div>
        </div>
      </div>

      <div className="flex items-start overflow-x-auto gap-6 px-6 md:px-12 no-scrollbar pb-4 min-h-[340px]">
        {seeded.map((r, i) => {
          // Reproduce the live row's star recompute from the seeded inputs, so
          // the SSR card's badge equals the snapshot's windValueStars exactly.
          const score = calculateWindValueScore({
            avgWindKts: r.avgWindSpeedKts,
            rideableHoursPct: kiteableHoursPct(r.forecast, 12),
            kiteableDaysPct: r.kiteableDaysPct,
          }).stars;
          return (
            <TrendingCard
              key={r.spot.destinationId ?? r.spot.id}
              ranked={r}
              index={i}
              score={score}
              siblings={[]}
            />
          );
        })}
      </div>
    </section>
  );
}
