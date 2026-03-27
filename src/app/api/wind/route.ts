import { NextResponse } from "next/server";
import { getAllSpots } from "@/lib/spots-db";
import { fetchAllWindForecasts } from "@/lib/wind-api";

export const revalidate = 1800; // 30 minutes

export async function GET() {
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
