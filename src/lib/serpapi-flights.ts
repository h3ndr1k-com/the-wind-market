// src/lib/serpapi-flights.ts
// SERVER-ONLY: SerpAPI Google Flights wrapper.
//
// Why SerpAPI: Amadeus self-service signup is closed to indie devs, Kiwi
// Tequila approvals are tightened. SerpAPI scrapes Google Flights and gives
// us the same prices users see on google.com/flights — accurate enough to
// trust on the deals page. Trade-off: results are display-only (no offer
// IDs that can be booked end-to-end), so booking flow continues to deep-link
// out. Phase 2 is deep-link-out anyway, so this is functionally aligned.
//
// Quota: only successful searches (HTTP 200 with results) count against the
// monthly cap. Cached, errored, and zero-result calls are free. The 10-min
// in-memory cache in flight-api.ts is the primary defense against burning
// the free 250/month tier.
//
// Docs: https://serpapi.com/google-flights-api

const SERPAPI_BASE_URL = "https://serpapi.com/search.json";
const SERPAPI_KEY = process.env.SERPAPI_KEY ?? "";

export const SERPAPI_CONFIGURED = !!SERPAPI_KEY;

export interface SerpapiOfferResult {
  amount: string;
  currency: string;
  offerId: string;
  outboundStops: number;
  outboundDurationMin?: number;
  outboundDepartTime?: string;
  carrier?: string;
  carrierIata?: string;
  // SerpAPI doesn't expose a ticketing deadline. Always null.
  lastTicketingDate: null;
}

// Subset of the SerpAPI Google Flights response we actually consume. The full
// schema is much larger (carbon emissions, price insights, layover detail,
// extensions). Pulling only what we render keeps the typecheck honest about
// what we're trusting.
interface SerpapiFlightSegment {
  departure_airport?: { id?: string; time?: string };
  arrival_airport?: { id?: string; time?: string };
  duration?: number;          // minutes
  airline?: string;           // marketing carrier name
  airline_logo?: string;
  flight_number?: string;     // e.g. "AC 1234"
}

interface SerpapiFlightOption {
  flights: SerpapiFlightSegment[];
  total_duration?: number;    // minutes for the full slice incl. layovers
  price?: number;             // total price as a number
  type?: string;              // "Round trip" | "One way"
  departure_token?: string;   // route token for follow-up queries
}

interface SerpapiResponse {
  best_flights?: SerpapiFlightOption[];
  other_flights?: SerpapiFlightOption[];
  // SerpAPI returns search_metadata.status: "Success" | "Error" | etc.
  search_metadata?: { status?: string };
  error?: string;
}

/**
 * Fetch the cheapest Google Flights offer for a route via SerpAPI.
 * Returns null when:
 *   - SERPAPI_KEY missing
 *   - past-date or malformed inputs (we skip the call to save quota)
 *   - SerpAPI returns no flights for the route
 *   - SerpAPI errors (rate limit, scraper block, quota exhausted)
 *
 * Callers should treat null as "SerpAPI has nothing here" and fall back
 * to Amadeus/Duffel.
 */
export async function fetchSerpapiCheapestOffer(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string
): Promise<SerpapiOfferResult | null> {
  if (!SERPAPI_KEY) return null;

  // Quota guard: skip past-date queries — they always succeed (count against
  // quota) but return zero useful results. Today's date in UTC is fine for
  // intl departures since most travel planning happens days ahead.
  const today = new Date().toISOString().slice(0, 10);
  if (depart < today) {
    console.log(
      `[serpapi] skip past_date origin=${origin} dest=${destination} depart=${depart} (today=${today})`
    );
    return null;
  }

  const url = new URL(SERPAPI_BASE_URL);
  url.searchParams.set("engine", "google_flights");
  url.searchParams.set("api_key", SERPAPI_KEY);
  url.searchParams.set("departure_id", origin.toUpperCase());
  url.searchParams.set("arrival_id", destination.toUpperCase());
  url.searchParams.set("outbound_date", depart);
  if (returnDate) {
    url.searchParams.set("return_date", returnDate);
    url.searchParams.set("type", "1");  // round trip
  } else {
    url.searchParams.set("type", "2");  // one way
  }
  url.searchParams.set("adults", String(adults));
  url.searchParams.set("currency", currency.toUpperCase());
  url.searchParams.set("hl", "en");
  // SerpAPI's `stops` semantics are non-obvious: 1=nonstop only, 2=≤1 stop,
  // 3=≤2 stops. Setting stops=1 silently empties results for routes with no
  // nonstops (e.g. YYZ→AUA). We omit the param and post-filter instead so
  // the cap is "≤1 connection" regardless of how Google labels each option.
  // Same approach as the Amadeus wrapper.

  const start = Date.now();
  let res: Response;
  try {
    res = await fetch(url.toString(), { headers: { Accept: "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown";
    console.warn(
      `[serpapi] network_error origin=${origin} dest=${destination} depart=${depart} msg=${msg}`
    );
    return null;
  }
  const latencyMs = Date.now() - start;

  if (!res.ok) {
    console.log(
      `[serpapi] http_error status=${res.status} origin=${origin} dest=${destination} depart=${depart} latency_ms=${latencyMs}`
    );
    return null;
  }

  const json = (await res.json()) as SerpapiResponse;
  if (json.error || json.search_metadata?.status === "Error") {
    console.warn(
      `[serpapi] api_error origin=${origin} dest=${destination} msg=${json.error ?? json.search_metadata?.status}`
    );
    return null;
  }

  // Both arrays may be present. best_flights = Google's curated picks
  // (usually faster/preferred); other_flights = the rest. We want the
  // cheapest across both.
  const all = [...(json.best_flights ?? []), ...(json.other_flights ?? [])];
  if (all.length === 0) {
    console.log(
      `[serpapi] empty origin=${origin} dest=${destination} depart=${depart} latency_ms=${latencyMs}`
    );
    return null;
  }

  // Filter out malformed entries (price missing or zero, no segments).
  // Also cap at ≤1 connection per slice (segments.length <= 2) — the
  // user-facing rule is "no triple-layover nightmares". Doing this in code
  // rather than via the SerpAPI `stops` param because that param's "1"
  // means "nonstop only" and silently empties routes without a direct.
  const valid = all.filter(
    (f) =>
      typeof f.price === "number" &&
      f.price > 0 &&
      f.flights.length > 0 &&
      f.flights.length <= 2
  );
  if (valid.length === 0) {
    console.log(
      `[serpapi] empty_after_stop_filter origin=${origin} dest=${destination} depart=${depart} raw=${all.length}`
    );
    return null;
  }

  valid.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  const cheapest = valid[0];

  const segments = cheapest.flights;
  const outboundStops = segments.length - 1;
  const firstSegment = segments[0];
  const carrierName = firstSegment.airline;
  // Extract 2-letter IATA from "AC 1234" → "AC".
  const flightNumber = firstSegment.flight_number ?? "";
  const carrierIataMatch = flightNumber.match(/^([A-Z0-9]{2})\s/);
  const carrierIata = carrierIataMatch?.[1];

  const result: SerpapiOfferResult = {
    amount: String(cheapest.price),
    currency: currency.toUpperCase(),
    // SerpAPI doesn't return a stable offer ID. Build a deterministic one
    // from the route + first segment so cache lookups remain referentially
    // stable across re-renders.
    offerId: `serp-${origin}-${destination}-${depart}-${flightNumber.replace(/\s+/g, "")}`,
    outboundStops,
    outboundDurationMin: cheapest.total_duration ?? firstSegment.duration,
    outboundDepartTime: firstSegment.departure_airport?.time,
    carrier: carrierName,
    carrierIata,
    lastTicketingDate: null,
  };

  console.log(
    `[serpapi] ok origin=${origin} dest=${destination} depart=${depart} amount=${result.amount} ${result.currency} stops=${outboundStops} carrier=${carrierName ?? "?"} latency_ms=${latencyMs}`
  );

  return result;
}
