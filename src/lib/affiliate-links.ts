// Affiliate deep-link builder for Booking.com — the sole hotel partner. The
// URL is built client-side at click time so we don't precompute thousands of
// dead links during build. The affiliate ID comes from a NEXT_PUBLIC_* env
// var; the URL still works without it (no commission earned).
//
//   - NEXT_PUBLIC_BOOKING_AID (falls back to NEXT_PUBLIC_AFFILIATE_MARKER)
//
// NEXT_PUBLIC_ because the value is an attribution ID, not a secret.
//
// Flight (Skyscanner) builders live in booking-links.ts — re-exported here so
// existing `@/lib/affiliate-links` imports keep working.

import {
  buildBookingUrl as buildSkyscannerBookingUrl,
  buildSkyscannerSearchUrl,
  buildSkyscannerRouteUrl,
  buildSkyscannerUrl,
} from "@/lib/booking-links";

export {
  buildSkyscannerSearchUrl,
  buildSkyscannerRouteUrl,
  buildSkyscannerUrl,
};

const FALLBACK_MARKER = process.env.NEXT_PUBLIC_AFFILIATE_MARKER ?? "";
const BOOKING_AID = process.env.NEXT_PUBLIC_BOOKING_AID ?? FALLBACK_MARKER;

/**
 * Skyscanner URL for homepage Trending "Check flights" CTAs. Prefers a routed
 * search when `origin` is known; otherwise links to the destination hub.
 * Leave the route undated until both travel dates are selected.
 * Referral day-view is used automatically when the media partner id is set
 * (see buildBookingUrl in booking-links.ts).
 */
export function buildTrendingFlightUrl(opts: {
  origin?: string;
  destination: string;
  depart?: string;
  returnDate?: string | null;
}): string {
  const dest = opts.destination.toUpperCase();
  const origin = opts.origin?.toUpperCase();

  const { depart, returnDate } = opts;
  if (origin && !(depart && returnDate)) return buildSkyscannerRouteUrl(origin, dest);

  if (origin) {
    return buildSkyscannerBookingUrl({
      origin,
      destination: dest,
      depart,
      returnDate,
    });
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

/** Hotel affiliate deep-link (Booking.com). Not the flight booking builder. */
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
