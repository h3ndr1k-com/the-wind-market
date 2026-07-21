import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { DealsClient } from "./DealsClient";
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
    <main className="pt-16 pb-16 min-h-screen relative">
      {/* Reserves the hydrated page's above-grid height (hero + horizon
          banner + sort row): measured 612px mobile / 377px at md on the
          default anonymous view. Without the reserve, the Suspense swap
          pushed the card grid ~390px down — 0.13–0.18 CLS on its own. */}
      <div className="min-h-[612px] md:min-h-[377px]">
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
            </div>
          </div>
        </section>
      </div>
      <div className="px-6 md:px-12 max-w-6xl mx-auto w-full">
        <div className="min-h-[480px] flex items-center justify-center px-6">
          <div className="w-full max-w-sm">
            <ProgressBar
              indeterminate
              label="Preparing wind and live fares…"
            />
          </div>
        </div>
      </div>
    </main>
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
