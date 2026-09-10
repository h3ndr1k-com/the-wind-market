// Affiliate deep-link builder for Booking.com — the sole hotel partner. The
// URL is built client-side at click time so we don't precompute thousands of
// dead links during build. The affiliate ID comes from a NEXT_PUBLIC_* env
// var; the URL still works without it (no commission earned).
//
//   - NEXT_PUBLIC_BOOKING_AID (falls back to NEXT_PUBLIC_AFFILIATE_MARKER)
//
// NEXT_PUBLIC_ because the value is an attribution ID, not a secret.

const FALLBACK_MARKER = process.env.NEXT_PUBLIC_AFFILIATE_MARKER ?? "";
const BOOKING_AID = process.env.NEXT_PUBLIC_BOOKING_AID ?? FALLBACK_MARKER;
function skyscannerMediaPartnerId(): string {
  // Skyscanner Affiliates (Impact) media partner id — optional. When set, flight
  // CTAs route through Skyscanner's referrals API for commission attribution.
  // Sign up: https://www.partners.skyscanner.net/ — find mediaPartnerId in Impact.
  // NEXT_PUBLIC_ because it is an attribution id, not a secret. Direct deep-links
  // still work when unset (no commission earned).
  return process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID ?? "";
}

// Skyscanner search URL for a route, built at call time. Used as the fallback
// CTA when Duffel returns no bookable price (common for thin-inventory
// destinations) — gives users a working path to search flights. Date format:
// YYMMDD (first 2 chars of YYYY-MM-DD stripped, dashes removed).
export function buildSkyscannerUrl(
  origin: string,
  destination: string,
  depart: string,
  returnDate?: string | null,
): string {
  const fmt = (d: string) => d.slice(2).replace(/-/g, "");
  const base = `https://www.skyscanner.net/transport/flights/${origin.toLowerCase()}/${destination.toLowerCase()}/${fmt(depart)}`;
  return returnDate ? `${base}/${fmt(returnDate)}/` : `${base}/`;
}

// Origin-less Skyscanner fallback: links to the "cheap flights to {dest}"
// landing page where the user picks their origin. Used by Trending when no
// origin is resolved (no airport set + geolocation failed) so a best-wind card
// still offers a real price path instead of a dead end.
export function buildSkyscannerSearchUrl(destination: string): string {
  return `https://www.skyscanner.net/transport/flights-to/${destination.toLowerCase()}/`;
}

function skyscannerReferralDayView(
  origin: string,
  destination: string,
  depart: string,
  returnDate?: string | null,
): string {
  const url = new URL(
    "https://www.skyscanner.net/g/referrals/v1/flights/day-view/",
  );
  url.searchParams.set("mediaPartnerId", skyscannerMediaPartnerId());
  url.searchParams.set("origin", origin.toLowerCase());
  url.searchParams.set("destination", destination.toLowerCase());
  url.searchParams.set("outboundDate", depart);
  if (returnDate) url.searchParams.set("inboundDate", returnDate);
  return url.toString();
}

function skyscannerReferralCheapFlightsTo(destination: string): string {
  const url = new URL(
    "https://www.skyscanner.net/g/referrals/v1/flights/cheap-flights-to/",
  );
  url.searchParams.set("mediaPartnerId", skyscannerMediaPartnerId());
  url.searchParams.set("destination", destination.toLowerCase());
  return url.toString();
}

/**
 * Skyscanner URL for homepage Trending "Check flights" CTAs. Prefers a routed
 * search when `origin` is known; otherwise links to cheap-flights-to {IATA}.
 * Sample dates default to ~60 days out (7-night trip) when not supplied.
 */
export function buildTrendingFlightUrl(opts: {
  origin?: string;
  destination: string;
  depart?: string;
  returnDate?: string | null;
}): string {
  const dest = opts.destination.toUpperCase();
  const origin = opts.origin?.toUpperCase();

  let depart = opts.depart;
  let returnDate = opts.returnDate;
  if (!depart) {
    const d = new Date();
    d.setDate(d.getDate() + 60);
    depart = d.toISOString().slice(0, 10);
    const r = new Date(d);
    r.setDate(r.getDate() + 7);
    returnDate = r.toISOString().slice(0, 10);
  }

  if (origin && skyscannerMediaPartnerId()) {
    return skyscannerReferralDayView(origin, dest, depart, returnDate);
  }
  if (origin) {
    return buildSkyscannerUrl(origin, dest, depart, returnDate);
  }

  if (skyscannerMediaPartnerId()) {
    return skyscannerReferralCheapFlightsTo(dest);
  }
  return buildSkyscannerSearchUrl(dest);
}

// Travelpayouts (Aviasales) Data API returns a `link` that's a relative
// Aviasales search path (e.g. "/searches/..."). Resolve it to an absolute URL
// and stamp our affiliate marker so the click attributes to our account. The
// marker is the same NEXT_PUBLIC_AFFILIATE_MARKER attribution ID used elsewhere
// (not a secret). Link still works without it (no commission earned).
export function wrapTravelpayoutsLink(link: string): string {
  if (!link) return "";
  const base = link.startsWith("http") ? link : `https://www.aviasales.com${link}`;
  if (!FALLBACK_MARKER) return base;
  try {
    const url = new URL(base);
    url.searchParams.set("marker", FALLBACK_MARKER);
    return url.toString();
  } catch {
    return base;
  }
}

export function buildBookingUrl(
  query: string,
  depart: string | null,
  returnDate: string | null
): string {
  const url = new URL("https://www.booking.com/searchresults.html");
  url.searchParams.set("ss", query);
  if (depart) url.searchParams.set("checkin", depart);
  if (returnDate) url.searchParams.set("checkout", returnDate);
  if (BOOKING_AID) url.searchParams.set("aid", BOOKING_AID);
  return url.toString();
}
