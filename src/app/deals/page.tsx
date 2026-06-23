import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { DealsClient } from "./DealsClient";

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

export default async function DealsPage() {
  const spots = await getAllSpots();

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-surface-dim flex items-center justify-center">
          <span className="text-on-surface-variant">Loading deals...</span>
        </div>
      }
    >
      <DealsClient spots={spots} />
    </Suspense>
  );
}
