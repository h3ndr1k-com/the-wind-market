import { Suspense } from "react";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { getSpotBySlug } from "@/lib/spots-db";
import { getLocationBySlug } from "@/lib/locations-data-helpers";
import { fetchCachedWindForecasts } from "@/lib/wind-api";
import { SpotDetail } from "@/components/spots/spot-detail";
import { JsonLd } from "@/components/seo/json-ld";
import { spotSchema, SITE_URL } from "@/lib/seo";
import { getSpotImageAbsolute } from "@/lib/spot-images";
import { getSpotOverview } from "@/lib/spot-content";
import { getAllSpots } from "@/lib/spots-db";
import { getGuidesBySpotId } from "@/lib/guides";
import { getPostsBySpotId } from "@/lib/blog";
import { spotPlaceLabel } from "@/lib/spot-label";

// Prerender ALL spots at build. fetchCachedWindForecasts is cache-only — it
// never fans out to Open-Meteo, so the build does zero live wind calls; the
// forecast hydrates client-side (SpotDetail's useWindData) when the server
// forecast comes back empty. Building all ~416 pages costs only the static
// render itself, but gives every spot CDN-edge delivery instead of a cold ISR
// render on first hit (which was costing 800–1500ms TTFB for non-enriched
// spots). Build time impact is minor — these are template renders with no
// data fetching.
export const dynamicParams = true;
export const revalidate = 1800; // 30 min — matches wind cache TTL

export async function generateStaticParams() {
  const spots = await getAllSpots();
  return spots.map((s) => ({ id: s.id }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const spot = await getSpotBySlug(id);
  if (!spot) return {};
  const title = spotPlaceLabel(spot.name, spot.country);
  const description = `${spot.name} kite spot in ${spot.country} — wind forecast, riding conditions, flight prices, and where to stay.`;
  const image = getSpotImageAbsolute(spot.id, SITE_URL);
  return {
    title,
    description,
    openGraph: { title, description, type: "article", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
    alternates: { canonical: `/spots/${spot.id}` },
  };
}

export default async function SpotPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const spot = await getSpotBySlug(id);
  if (!spot) notFound();
  // Retired or merged id: next.config.ts already 301s; this covers any
  // path that reaches the page directly.
  if (spot.id !== id) permanentRedirect(`/spots/${spot.id}`);

  // A live Open-Meteo call during this cached render makes Next return 500.
  // The warm-wind cron fills the saved forecast.
  const forecasts = await fetchCachedWindForecasts([spot], {
    backgroundRefresh: false,
  });
  const hourly = forecasts.get(spot.id) ?? [];
  const location = spot.locationSlug ? getLocationBySlug(spot.locationSlug) : null;
  const overview = getSpotOverview(spot.id);
  const relatedGuides = getGuidesBySpotId(spot.id);
  const relatedBlog = getPostsBySpotId(spot.id)[0];
  // Prefer a spot-guide blog post; fall back to a related guide page.
  const aboutGuideHref = relatedBlog
    ? `/blog/${relatedBlog.slug}`
    : relatedGuides[0]
      ? `/guides/${relatedGuides[0].slug}`
      : null;

  return (
    <Suspense>
      <JsonLd data={spotSchema(spot, overview)} />
      <SpotDetail
        spot={spot}
        hourly={hourly}
        location={location}
        aboutGuideHref={aboutGuideHref}
      />
      {relatedGuides.length > 0 && (
        <aside className="mx-auto max-w-4xl px-4 pb-12">
          <h2 className="mb-3 text-lg font-semibold text-on-surface">Related guides</h2>
          <ul className="list-none p-0 m-0 space-y-2">
            {relatedGuides.map((g) => (
              <li key={g.slug} className="m-0">
                <Link
                  href={`/guides/${g.slug}`}
                  className="block rounded-xl bg-surface-container-high p-4 ring-1 ring-black/5 transition hover:ring-primary/40 no-underline"
                >
                  <div className="text-sm font-medium text-on-surface">{g.frontmatter.title}</div>
                  <div className="mt-1 text-xs text-on-surface-variant">{g.frontmatter.description}</div>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </Suspense>
  );
}
