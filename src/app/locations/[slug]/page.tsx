import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getAllLocations, getLocationBySlug, getSpotsByLocationSlug } from "@/lib/locations-data-helpers";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { LocationDetail } from "@/components/locations/location-detail";

export async function generateStaticParams() {
  const locations = getAllLocations();
  return locations.map((l) => ({ slug: l.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const location = getLocationBySlug(slug);
  if (!location) return {};
  const title = `${location.name}, ${location.country}`;
  const description = `${location.name} kite destination — best months, wind forecast across local spots, where to stay, and how to get there.`;
  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
    alternates: { canonical: `/locations/${location.slug}` },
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
  const forecasts = await fetchAllWindForecasts(spots);

  return (
    <LocationDetail
      location={location}
      spots={spots}
      forecasts={Object.fromEntries(forecasts)}
    />
  );
}
