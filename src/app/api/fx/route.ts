// GET /api/fx
// Returns the shared Frankfurter FX table (ECB rates) for client-side
// conversion of modeled fare estimates into the trip display currency.
// Live Duffel quotes are still converted server-side in /api/flights/*.

import { NextResponse } from "next/server";
import { getFxTable } from "@/lib/fx-rates";

export async function GET(): Promise<NextResponse> {
  const table = await getFxTable();
  if (!table) {
    return NextResponse.json(
      { error: "fx_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(table, {
    headers: {
      // Align with Frankfurter weekday updates; browsers + CDN can share.
      "Cache-Control": "public, max-age=21600, stale-while-revalidate=86400",
    },
  });
}
