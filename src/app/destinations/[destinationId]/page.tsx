import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { HourlyWind } from "@/types";
import {
  buildDestinations,
  transferSummary,
  representativeAirport,
} from "@/lib/destinations";
import { fetchCachedWindForecasts } from "@/lib/wind-api";
import { DestinationDetail } from "@/components/destinations/destination-detail";
import { getGuidesByDestinationId } from "@/lib/guides";
import { JsonLd } from "@/components/seo/json-ld";
import { destinationSchema } from "@/lib/seo";

// Render on-demand (ISR); forecasts read from the prewarmed cache only.
// `force-static` is removed — it's incompatible with on-demand revalidation
// and forced all 284 destination pages to prerender (Open-Meteo 429 storm).
export const dynamicParams = true;
export const revalidate = 1800; // 30 min — matches wind cache TTL

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ destinationId: string }>;
}): Promise<Metadata> {
  const { destinationId } = await params;
  const dest = buildDestinations().find((d) => d.id === destinationId);
  if (!dest) return {};
  const airport = representativeAirport(dest);
  const summary = transferSummary(dest);
  const headline = dest.spots[0]?.name ?? dest.id;
  const title = `${headline}, ${dest.country}`;
  const description = `${dest.country} kite destination — fly into ${airport} (${summary}). Wind forecast, constituent spots, flight prices, where to stay.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
    alternates: { canonical: `/destinations/${dest.id}` },
  };
}

export default async function DestinationPage({
  params,
}: {
  params: Promise<{ destinationId: string }>;
}) {
  const { destinationId } = await params;
  const destination = buildDestinations().find((d) => d.id === destinationId);
  if (!destination) notFound();

  const forecastMap = await fetchCachedWindForecasts(destination.spots);
  // Map -> plain object so Next.js can serialise the server-rendered prop
  // across the server -> client boundary.
  const forecasts: Record<string, HourlyWind[]> = {};
  for (const spot of destination.spots) {
    forecasts[spot.id] = forecastMap.get(spot.id) ?? [];
  }

  const relatedGuides = getGuidesByDestinationId(destination.id);

  return (
    <Suspense>
      <JsonLd
        data={destinationSchema({
          id: destination.id,
          country: destination.country,
          primaryAirport: representativeAirport(destination),
          centroid: destination.centroid,
          name: destination.spots[0]?.name ?? destination.id,
        })}
      />
      <DestinationDetail destination={destination} forecasts={forecasts} />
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
