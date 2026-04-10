import { NextResponse } from "next/server";
import { z } from "zod";
import { getAllSpots } from "@/lib/spots-db";
import { fetchAllWindForecasts } from "@/lib/wind-api";

export const revalidate = 1800; // 30 minutes

// Zod schema for /api/wind query params.
// Currently accepts an optional spotId filter. Zod guard required per SEC-03.
const WindQuerySchema = z.object({
  spotId: z.string().optional(),
});

export async function GET(request: Request) {
  // Validate query params — 400 on schema violation
  const url = new URL(request.url);
  const params = Object.fromEntries(url.searchParams.entries());
  const parsed = WindQuerySchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_params", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  try {
    const spots = await getAllSpots();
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
