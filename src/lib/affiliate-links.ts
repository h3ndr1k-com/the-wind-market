// Affiliate deep-link builders for the three hotel partners. Each URL is
// constructed client-side at click time so we don't precompute thousands of
// dead links during build. Affiliate IDs come from NEXT_PUBLIC_* env vars; the
// URLs still work without them (no commission earned).
//
// Per-provider override env vars (each falls back to the umbrella marker):
//   - NEXT_PUBLIC_BOOKING_AID
//   - NEXT_PUBLIC_AGODA_CID
//   - NEXT_PUBLIC_HOSTELWORLD_AFFILIATE
//   - NEXT_PUBLIC_AFFILIATE_MARKER (umbrella fallback)
//
// All NEXT_PUBLIC_ because the values are attribution IDs, not secrets.

const FALLBACK_MARKER = process.env.NEXT_PUBLIC_AFFILIATE_MARKER ?? "";
const BOOKING_AID = process.env.NEXT_PUBLIC_BOOKING_AID ?? FALLBACK_MARKER;
const AGODA_CID = process.env.NEXT_PUBLIC_AGODA_CID ?? FALLBACK_MARKER;
const HOSTELWORLD_AFFILIATE = process.env.NEXT_PUBLIC_HOSTELWORLD_AFFILIATE ?? FALLBACK_MARKER;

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

export function buildAgodaUrl(
  query: string,
  depart: string | null,
  returnDate: string | null
): string {
  const url = new URL("https://www.agoda.com/search");
  url.searchParams.set("city", query);
  if (depart) url.searchParams.set("checkIn", depart);
  if (returnDate) url.searchParams.set("checkOut", returnDate);
  if (AGODA_CID) url.searchParams.set("cid", AGODA_CID);
  return url.toString();
}

export function buildHostelworldUrl(
  query: string,
  depart: string | null,
  returnDate: string | null
): string {
  const url = new URL("https://www.hostelworld.com/s");
  url.searchParams.set("q", query);
  if (depart) url.searchParams.set("date-start", depart);
  if (returnDate) url.searchParams.set("date-end", returnDate);
  if (HOSTELWORLD_AFFILIATE) url.searchParams.set("affiliate", HOSTELWORLD_AFFILIATE);
  return url.toString();
}
