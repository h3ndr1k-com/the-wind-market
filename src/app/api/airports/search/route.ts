// GET /api/airports/search?q=quebec[&limit=8]
// Server-side airport autocomplete over the OurAirports-generated catalog.
// Client AirportAutocomplete can call this or use searchAirports() locally;
// this route exists for profile/server callers and keeps the search contract
// stable if we ever move the catalog off the client bundle.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAirportByIata, searchAirports } from "@/lib/airports";

export const dynamic = "force-dynamic";

const Query = z.object({
  q: z.string().trim().min(1).max(64).optional(),
  iata: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export async function GET(request: NextRequest) {
  const parsed = Query.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { q, iata, limit } = parsed.data;

  if (iata) {
    const airport = getAirportByIata(iata);
    if (!airport) {
      return NextResponse.json({ airports: [], count: 0 });
    }
    return NextResponse.json({
      airports: [
        {
          iata: airport.iata,
          city: airport.city,
          country: airport.country,
          name: airport.name,
          currency: airport.currency,
          lat: airport.lat ?? null,
          lon: airport.lon ?? null,
        },
      ],
      count: 1,
    });
  }

  if (!q) {
    return NextResponse.json(
      { error: "provide q= or iata=" },
      { status: 400 },
    );
  }

  const results = searchAirports(q, limit).map((a) => ({
    iata: a.iata,
    city: a.city,
    country: a.country,
    name: a.name,
    currency: a.currency,
    lat: a.lat ?? null,
    lon: a.lon ?? null,
  }));

  return NextResponse.json({ airports: results, count: results.length });
}
