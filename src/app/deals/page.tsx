import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { DealsClient } from "./DealsClient";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";
import { DealCardSkeleton } from "@/components/destinations/deal-card-skeleton";
import { ProgressBar } from "@/components/ui/progress-bar";

export const metadata: Metadata = {
  title: "Kite Trip Deals — Best Wind for Your Money",
  description:
    "Live flight prices ranked against wind quality across 450+ kite, wing, and windsurf spots. Find the cheapest trips with the best wind right now.",
  alternates: { canonical: "/deals" },
};

// ISR: regenerate the static shell every 30 minutes. The page body is fully
// client-rendered (DealsClient owns wind + price fetching), so the only
// server work is the spot list — which never changes within a deploy. Caching
// the shell at the Vercel CDN edge eliminates ~500–1000ms of TTFB on every
// repeat visit (previously dynamic-rendered on every request).
export const revalidate = 1800;

// Server-rendered shell mirroring DealsClient's above-the-fold geometry.
// DealsClient suspends on useSearchParams until the client bundle hydrates,
// so whatever renders here IS the page's first paint — and this H1 is the
// LCP element. It must be real text with the same classes and position as
// the client hero, and block heights must match, so the hydration swap
// repaints in place instead of shifting layout. Before this shell, LCP
// carried a ~3.7s render delay (mobile 76) and the fallback→hero swap
// alone scored 0.18 CLS.
function DealsShell() {
  return (
    <>
      <TopNav />
      <main className="pt-16 pb-16 min-h-screen relative">
        <section className="relative">
          <div className="relative px-6 md:px-12 pt-8 pb-12 max-w-6xl mx-auto w-full">
            <div className="flex items-center gap-1 text-sm text-on-surface-variant mb-6">
              <span className="material-symbols-outlined text-sm">arrow_back</span>
              Back to search
            </div>
            <div className="text-center">
              <h1 className="text-4xl md:text-6xl font-headline font-bold tracking-tighter mb-3">
                Best <span className="text-primary italic">wind deals</span>
              </h1>
              <div className="flex flex-wrap justify-center gap-2 mb-5 text-xs text-on-surface-variant">
                <span className="rounded-md bg-surface-container-high/70 px-2.5 py-1.5">
                  Flexible · 7 days
                </span>
                <span className="rounded-md bg-surface-container-high/70 px-2.5 py-1.5">
                  Worldwide
                </span>
              </div>
              <div className="max-w-md mx-auto">
                <div className="flex items-center gap-3 px-5 py-4 bg-surface-container-high rounded-2xl border border-outline-variant/40 h-[72px]" />
              </div>
            </div>
          </div>
        </section>
        <div className="px-6 md:px-12 my-8 max-w-6xl mx-auto w-full">
          <span className="text-[10px] uppercase tracking-widest font-bold text-on-surface block mb-3">
            Sort By
          </span>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:items-center">
            <div className="h-10 rounded-lg bg-surface-container-highest/20 border border-primary/40" />
            <div className="h-10 rounded-lg bg-surface-container-highest/20 border border-primary/40" />
            <div className="h-10 rounded-lg bg-surface-container-highest/20 border border-primary/40" />
            <div className="h-10 rounded-lg bg-surface-container-highest/20 border border-outline-variant/30" />
          </div>
        </div>
        <div
          className="max-w-6xl mx-auto px-6 md:px-12 mb-6 min-h-[52px]"
          aria-hidden
        />
        <div className="px-6 md:px-12 pb-12 md:pb-16 max-w-6xl mx-auto w-full">
          <div className="mb-4 max-w-sm">
            <ProgressBar indeterminate label="Preparing wind data…" />
          </div>
          <div className="grid grid-cols-1 gap-4">
            <DealCardSkeleton />
            <DealCardSkeleton />
            <DealCardSkeleton />
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

export default async function DealsPage() {
  const spots = await getAllSpots();

  return (
    <Suspense fallback={<DealsShell />}>
      <DealsClient spots={spots} />
    </Suspense>
  );
}
