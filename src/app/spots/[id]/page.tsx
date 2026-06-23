import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getSpotBySlug } from "@/lib/spots-db";
import { getLocationBySlug } from "@/lib/locations-data-helpers";
import { fetchCachedWindForecasts } from "@/lib/wind-api";
import { SpotDetail } from "@/components/spots/spot-detail";
import { JsonLd } from "@/components/seo/json-ld";
import { spotSchema } from "@/lib/seo";

// Render on-demand (ISR) instead of prerendering all 416 spots at build.
// Build-time prerender of every page fanned out to Open-Meteo and hit 429s;
// now forecasts come from the prewarmed cache only (see fetchCachedWindForecasts).
export const dynamicParams = true;
export const revalidate = 1800; // 30 min — matches wind cache TTL

// Render on-demand (ISR) instead of prerendering all 416 spots at build.
// Build-time prerender of every page fanned out to Open-Meteo and hit 429s;
// now forecasts come from the prewarmed cache only (see fetchCachedWindForecasts).
export const dynamicParams = true;
export const revalidate = 1800; // 30 min — matches wind cache TTL

export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const spot = await getSpotBySlug(id);
  if (!spot) return {};
  const title = `${spot.name}, ${spot.country}`;
  const description = `${spot.name} kite spot in ${spot.country} — wind forecast, riding conditions, flight prices, and where to stay.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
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

  const forecasts = await fetchCachedWindForecasts([spot]);
  const hourly = forecasts.get(spot.id) ?? [];
  const location = spot.locationSlug ? getLocationBySlug(spot.locationSlug) : null;

  return (
    <Suspense>
      <JsonLd data={spotSchema(spot)} />
      <SpotDetail spot={spot} hourly={hourly} location={location} />
    </Suspense>
  );
}
