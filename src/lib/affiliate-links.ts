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
