import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { HourlyWind } from "@/types";
import {
  buildDestinations,
  transferSummary,
  representativeAirport,
} from "@/lib/destinations";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { DestinationDetail } from "@/components/destinations/destination-detail";

export const dynamic = "force-static";

export async function generateStaticParams() {
  return buildDestinations().map((d) => ({ destinationId: d.id }));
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

  const forecastMap = await fetchAllWindForecasts(destination.spots);
  // Map -> plain object so Next.js can serialise the server-rendered prop
  // across the server -> client boundary.
  const forecasts: Record<string, HourlyWind[]> = {};
  for (const spot of destination.spots) {
    forecasts[spot.id] = forecastMap.get(spot.id) ?? [];
  }

  return (
    <Suspense>
      <DestinationDetail destination={destination} forecasts={forecasts} />
    </Suspense>
  );
}
