import { Suspense } from "react";
import type { Metadata } from "next";
import { getAllSpots } from "@/lib/spots-db";
import { JsonLd } from "@/components/seo/json-ld";
import { organizationSchema, websiteSchema } from "@/lib/seo";
import { HomeClient } from "./HomeClient";

// Spot data is static (in-memory KITE_SPOTS), so the home shell can be
// prerendered and served from the CDN instead of rendered per request — cuts
// the cold-start TTFB seen on desktop (1.69s). Wind/flight data still loads
// client-side after hydration, so freshness is unaffected.
export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// Skeleton paints layout chrome while HomeClient hydrates + the wind data
// resolves. Prior code had a bare <Suspense> with no fallback — the whole
// page stayed blank until hydration completed because useSearchParams
// suspends until then.
function HomeSkeleton() {
  return (
    <main className="pt-24 pb-32">
      {/* Static tagline — rendered in the server HTML so it's present and
          identical on every viewport before hydration. No skeleton pulse, so
          the headline never "pops in" when HomeClient takes over. */}
      <section className="px-4 sm:px-6 md:px-12 mb-12 sm:mb-20">
        <div className="w-full max-w-[1400px] mx-auto">
          <div className="max-w-4xl">
            <h1 className="text-4xl sm:text-5xl md:text-7xl font-headline font-bold tracking-tighter leading-[0.95] sm:leading-[0.9] text-on-surface">
              The best{" "}
              <span className="text-tertiary">wind</span> for your{" "}
              <span className="text-primary italic">money</span>
            </h1>
          </div>
        </div>
      </section>
      <div className="px-6 md:px-12 mb-24">
        <div className="h-3 w-32 bg-surface-container/40 rounded animate-pulse mb-2" />
        <div className="h-8 w-48 bg-surface-container/50 rounded animate-pulse mb-6" />
        <div className="flex gap-6 overflow-hidden">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="min-w-[280px] md:min-w-[320px] h-72 bg-surface-container/40 rounded-2xl animate-pulse"
            />
          ))}
        </div>
      </div>
    </main>
  );
}

export default async function HomePage() {
  const spots = await getAllSpots();
  return (
    <>
      <JsonLd data={[organizationSchema(), websiteSchema()]} />
      <Suspense fallback={<HomeSkeleton />}>
        <HomeClient spots={spots} />
      </Suspense>
    </>
  );
}
