import { notFound } from "next/navigation";
import { getAllSpots, getSpotBySlug } from "@/lib/spots-db";
import { fetchAllWindForecasts } from "@/lib/wind-api";
import { groupForecastByDay } from "@/lib/scoring";
import { SpotDetail } from "@/components/spots/spot-detail";

export async function generateStaticParams() {
  const spots = await getAllSpots();
  return spots.map((s) => ({ id: s.id }));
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
  const days = groupForecastByDay(hourly);

  return <SpotDetail spot={spot} days={days} />;
}
