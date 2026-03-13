import { createServerClient } from "./supabase/server";
import { KiteSpot } from "@/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapRow(row: any): KiteSpot {
  return {
    id: row.slug,
    name: row.name,
    country: row.country,
    lat: row.lat,
    lon: row.lon,
    conditions: row.conditions,
    skillLevels: row.skill_levels,
    bestMonths: row.best_months,
    nearestAirport: row.nearest_airport,
    description: row.description,
  };
}

export async function getAllSpots(): Promise<KiteSpot[]> {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("spots")
    .select("*")
    .order("name");
  if (error) throw new Error(`Failed to fetch spots: ${error.message}`);
  return (data ?? []).map(mapRow);
}

export async function getSpotBySlug(slug: string): Promise<KiteSpot | null> {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("spots")
    .select("*")
    .eq("slug", slug)
    .single();
  if (error) return null;
  return mapRow(data);
}
