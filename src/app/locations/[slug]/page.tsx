import { notFound } from "next/navigation";
import { getAllLocations, getLocationBySlug, getSpotsByLocationSlug, getHotelsByLocationSlug } from "@/lib/locations-data-helpers";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { LocationDetail } from "@/components/locations/location-detail";

export async function generateStaticParams() {
  const locations = getAllLocations();
  return locations.map((l) => ({ slug: l.slug }));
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
  const hotels = getHotelsByLocationSlug(slug);
  const forecasts = await fetchAllWindForecasts(spots);

  return (
    <LocationDetail
      location={location}
      spots={spots}
      forecasts={Object.fromEntries(forecasts)}
      hotels={hotels}
    />
  );
}
