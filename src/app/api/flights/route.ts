import { NextRequest, NextResponse } from "next/server";
import { getAmadeusClient, isAmadeusConfigured } from "@/lib/amadeus";
import { FlightOffer, FlightItinerary, FlightSegment } from "@/types";

// In-memory cache for flight searches (5-minute TTL)
const cache = new Map<string, { data: FlightOffer[]; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000;

function cacheKey(origin: string, destination: string, departure: string, returnDate: string): string {
  return `${origin}-${destination}-${departure}-${returnDate}`;
}

/**
 * Parse an Amadeus flight offer response into our FlightOffer type.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseFlightOffer(offer: any): FlightOffer {
  const outboundItinerary = offer.itineraries[0];
  const inboundItinerary = offer.itineraries[1];

  function parseItinerary(itin: { duration: string; segments: Array<{
    departure: { iataCode: string; terminal?: string; at: string };
    arrival: { iataCode: string; terminal?: string; at: string };
    carrierCode: string;
    number: string;
    duration: string;
  }>}): FlightItinerary {
    return {
      duration: itin.duration,
      segments: itin.segments.map((seg): FlightSegment => ({
        departure: {
          iataCode: seg.departure.iataCode,
          terminal: seg.departure.terminal,
          at: seg.departure.at,
        },
        arrival: {
          iataCode: seg.arrival.iataCode,
          terminal: seg.arrival.terminal,
          at: seg.arrival.at,
        },
        carrierCode: seg.carrierCode,
        number: seg.number,
        duration: seg.duration,
      })),
    };
  }

  const outbound = parseItinerary(outboundItinerary);
  const inbound = inboundItinerary ? parseItinerary(inboundItinerary) : outbound;

  return {
    id: offer.id,
    price: parseFloat(offer.price.total),
    currency: offer.price.currency,
    outbound,
    inbound,
    stops: outbound.segments.length - 1,
    airline: outbound.segments[0].carrierCode,
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const origin = searchParams.get("origin");
  const destination = searchParams.get("destination");
  const departureDate = searchParams.get("departureDate");
  const returnDate = searchParams.get("returnDate");
  const adults = searchParams.get("adults") || "1";

  if (!origin || !destination || !departureDate || !returnDate) {
    return NextResponse.json(
      { error: "Missing required parameters: origin, destination, departureDate, returnDate" },
      { status: 400 }
    );
  }

  // Check cache
  const key = cacheKey(origin, destination, departureDate, returnDate);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return NextResponse.json({
      origin,
      destination,
      departureDate,
      returnDate,
      offers: cached.data,
      cached: true,
    });
  }

  // Check if Amadeus is configured
  if (!isAmadeusConfigured()) {
    // Return mock data when API keys aren't set up yet
    const mockOffers = generateMockFlights(origin, destination, departureDate, returnDate);
    return NextResponse.json({
      origin,
      destination,
      departureDate,
      returnDate,
      offers: mockOffers,
      cached: false,
      mock: true,
    });
  }

  const amadeus = getAmadeusClient();
  if (!amadeus) {
    return NextResponse.json(
      { error: "Amadeus API not configured" },
      { status: 503 }
    );
  }

  try {
    const response = await amadeus.shopping.flightOffersSearch.get({
      originLocationCode: origin,
      destinationLocationCode: destination,
      departureDate,
      returnDate,
      adults,
      max: "10",
      currencyCode: "USD",
    });

    const offers: FlightOffer[] = response.data
      .slice(0, 10)
      .map(parseFlightOffer);

    // Cache the results
    cache.set(key, { data: offers, timestamp: Date.now() });

    return NextResponse.json({
      origin,
      destination,
      departureDate,
      returnDate,
      offers,
      cached: false,
    });
  } catch (error) {
    console.error("Amadeus API error:", error);
    // Fallback to mock data on API failure
    const mockOffers = generateMockFlights(origin, destination, departureDate, returnDate);
    return NextResponse.json({
      origin,
      destination,
      departureDate,
      returnDate,
      offers: mockOffers,
      cached: false,
      mock: true,
    });
  }
}

/**
 * Generate realistic mock flight data when Amadeus API isn't configured.
 * Prices are distance-based estimates.
 */
function generateMockFlights(
  origin: string,
  destination: string,
  departureDate: string,
  returnDate: string
): FlightOffer[] {
  // Base prices roughly by route type
  const seed = (origin + destination).split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  const basePrice = 200 + (seed % 600); // $200-$800 range

  const airlines = ["BA", "LH", "AF", "KL", "IB", "TK", "EK", "QR", "UA", "DL"];
  const durations = ["PT4H30M", "PT6H15M", "PT8H45M", "PT11H20M", "PT14H"];

  return Array.from({ length: 5 }, (_, i) => {
    const price = Math.round(basePrice * (0.8 + i * 0.15));
    const stops = i < 2 ? 0 : i < 4 ? 1 : 2;
    const airlineIdx = (seed + i) % airlines.length;
    const durationIdx = Math.min(i, durations.length - 1);

    const depHour = 6 + i * 3;
    const depTime = `${String(depHour).padStart(2, "0")}:${String((i * 17) % 60).padStart(2, "0")}:00`;

    return {
      id: `mock-${i + 1}`,
      price,
      currency: "USD",
      outbound: {
        duration: durations[durationIdx],
        segments: [
          {
            departure: { iataCode: origin, at: `${departureDate}T${depTime}` },
            arrival: { iataCode: stops > 0 ? "IST" : destination, at: `${departureDate}T${String(depHour + 4).padStart(2, "0")}:30:00` },
            carrierCode: airlines[airlineIdx],
            number: String(100 + seed % 900 + i),
            duration: stops > 0 ? "PT3H30M" : durations[durationIdx],
          },
          ...(stops > 0
            ? [
                {
                  departure: { iataCode: "IST", at: `${departureDate}T${String(depHour + 6).padStart(2, "0")}:00:00` },
                  arrival: { iataCode: destination, at: `${departureDate}T${String(depHour + 10).padStart(2, "0")}:30:00` },
                  carrierCode: airlines[airlineIdx],
                  number: String(200 + seed % 900 + i),
                  duration: "PT4H30M",
                },
              ]
            : []),
        ],
      },
      inbound: {
        duration: durations[durationIdx],
        segments: [
          {
            departure: { iataCode: destination, at: `${returnDate}T${depTime}` },
            arrival: { iataCode: origin, at: `${returnDate}T${String(depHour + 5).padStart(2, "0")}:00:00` },
            carrierCode: airlines[airlineIdx],
            number: String(300 + seed % 900 + i),
            duration: durations[durationIdx],
          },
        ],
      },
      stops,
      airline: airlines[airlineIdx],
    };
  });
}
