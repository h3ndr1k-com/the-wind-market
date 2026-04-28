import { NextResponse } from "next/server";
import { z } from "zod";
import { getAllSpots } from "@/lib/spots-db";
import { fetchAllWindForecasts } from "@/lib/wind-api";

export const revalidate = 1800; // 30 minutes

// 30 = enough for the deals page's destination-filtered candidate pool;
// homepage uses just 10. With BATCH_SIZE=5 in wind-api this is ~1.2s worst
// case, well under Open-Meteo's per-minute budget.
const MAX_SPOT_IDS = 30;

// Comma-separated spot IDs. Required — no fan-out fallback.
// Capped at MAX_SPOT_IDS so a stale or malicious client can't trigger a
// 339-spot fan-out that would burn Open-Meteo's rate limit.
const WindQuerySchema = z.object({
  spotIds: z
    .string()
    .min(1)
    .transform((s) => s.split(",").map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.string().min(1)).min(1).max(MAX_SPOT_IDS)),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const params = Object.fromEntries(url.searchParams.entries());
  const parsed = WindQuerySchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const requestedIds = new Set(parsed.data.spotIds);

  try {
    const allSpots = await getAllSpots();
    const spots = allSpots.filter((s) => requestedIds.has(s.id));
    const forecasts = await fetchAllWindForecasts(spots);

    const data: Record<string, unknown> = {};
    forecasts.forEach((hourly, spotId) => {
      data[spotId] = hourly;
    });

    return NextResponse.json({ forecasts: data });
  } catch (error) {
    console.error("Wind API error:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json(
      { error: "Failed to fetch wind data" },
      { status: 500 }
    );
  }
}
