import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getLocationBySlug,
  getSpotsByLocationSlug,
  preferredLocationCanonicalPath,
} from "@/lib/locations-data-helpers";
import { fetchCachedWindForecasts } from "@/lib/wind-api";
import { LocationDetail } from "@/components/locations/location-detail";
import { JsonLd } from "@/components/seo/json-ld";
import { locationSchema } from "@/lib/seo";
import { spotPlaceLabel } from "@/lib/spot-label";

// Render on-demand (ISR); forecasts read from the prewarmed cache only.
// See spots/[id]/page.tsx for rationale (build-time Open-Meteo 429 storm).
export const dynamicParams = true;
export const revalidate = 1800; // 30 min — matches wind cache TTL

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const location = getLocationBySlug(slug);
  if (!location) return {};
  const title = spotPlaceLabel(location.name, location.country);
  const description = `${location.name} kite destination — best months, wind forecast across local spots, where to stay, and how to get there.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
    alternates: { canonical: preferredLocationCanonicalPath(location.slug) },
  };
}

export default async function LocationPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const location = getLocationBySlug(slug);
  if (!location) notFound();

  const spots = getSpotsByLocationSlug(slug);
  // A live Open-Meteo call during this cached render makes Next return 500.
  // The warm-wind cron fills the saved forecast.
  const forecasts = await fetchCachedWindForecasts(spots, {
    backgroundRefresh: false,
  });

  return (
    <>
      <JsonLd data={locationSchema(location)} />
      <LocationDetail
        location={location}
        spots={spots}
        forecasts={Object.fromEntries(forecasts)}
      />
    </>
  );
}
