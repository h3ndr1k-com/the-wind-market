import { NextResponse } from "next/server";
import { KITE_SPOTS } from "@/lib/spots-data";
import { fetchAllWindForecasts } from "@/lib/wind-api";

export const revalidate = 1800; // 30 minutes

export async function GET() {
  try {
    const forecasts = await fetchAllWindForecasts(KITE_SPOTS);

    const data: Record<string, unknown> = {};
    forecasts.forEach((hourly, spotId) => {
      data[spotId] = hourly;
    });

    return NextResponse.json({ forecasts: data });
  } catch (error) {
    console.error("Wind API error:", error);
    return NextResponse.json(
      { error: "Failed to fetch wind data" },
      { status: 500 }
    );
  }
}
