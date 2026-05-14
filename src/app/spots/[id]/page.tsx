import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAllSpots, getSpotBySlug } from "@/lib/spots-db";
import { getLocationBySlug } from "@/lib/locations-data-helpers";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { groupForecastByDay } from "@/lib/scoring";
import { SpotDetail } from "@/components/spots/spot-detail";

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

  const forecasts = await fetchAllWindForecasts([spot]);
  const hourly = forecasts.get(spot.id) ?? [];
  const location = spot.locationSlug ? getLocationBySlug(spot.locationSlug) : null;

  return (
    <Suspense>
      <SpotDetail spot={spot} hourly={hourly} location={location} />
    </Suspense>
  );
}
