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

// Hosts a provider-supplied booking deep link may point at before we render it
// as an href. Both are our own affiliate partners: Duffel-sourced fares carry a
// Skyscanner URL, Travelpayouts-sourced fares carry an affiliate-wrapped
// Aviasales URL (see wrapTravelpayoutsLink). Aviasales was missing here, so
// every Travelpayouts fare failed the check and rendered a price with no Book
// CTA at all — a dead end on the page, and no commission on the click.
export const ALLOWED_BOOKING_HOSTS = [
  "www.skyscanner.net",
  "www.aviasales.com",
];

// Matched on the parsed hostname, never with startsWith on the raw string: a
// prefix check accepts "https://www.aviasales.com.evil.test/" and
// "https://www.aviasales.com@evil.test/", both of which navigate to evil.test.
// These URLs come from a provider response / the price cache and are rendered
// straight into an href, so a compromised or spoofed value would otherwise be a
// phishing primitive.
export function isAllowedBookingUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      ALLOWED_BOOKING_HOSTS.includes(parsed.hostname)
    );
  } catch {
    return false;
  }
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

// Travelpayouts (Aviasales) Data API returns a `link` that's a relative
// Aviasales search path (e.g. "/searches/..."). Resolve it to an absolute URL
// and stamp our affiliate marker so the click attributes to our account. The
// marker is the same NEXT_PUBLIC_AFFILIATE_MARKER attribution ID used elsewhere
// (not a secret). Link still works without it (no commission earned).
export function wrapTravelpayoutsLink(link: string): string {
  if (!link) return "";
  // TP normally sends a relative path, but absolute links do occur (regional
  // shards like aviasales.ru, search.aviasales.com). Passed through raw they
  // fail the render-time isAllowedBookingUrl check and the fare renders with no
  // booking link — the exact dead-end this module exists to prevent, back
  // silently. So every output is re-rooted onto the canonical allowed host —
  // the input host is only checked for INTENT (is this an Aviasales search at
  // all?), never trusted: anything non-Aviasales (tp.media redirectors etc.)
  // returns "" and callers fall through to the Skyscanner CTA instead of an
  // unclickable price. Parsing WITH a base handles relative paths, absolute
  // URLs of any scheme casing, and protocol-relative //host/... uniformly —
  // string-prefix sniffing misclassified "HTTPS://..." as a path.
  let parsed: URL;
  try {
    parsed = new URL(link, "https://www.aviasales.com");
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  if (!/(^|\.)aviasales\.[a-z]{2,6}$/.test(parsed.hostname)) return "";
  const url = new URL(
    `https://www.aviasales.com${parsed.pathname}${parsed.search}${parsed.hash}`,
  );
  if (FALLBACK_MARKER) url.searchParams.set("marker", FALLBACK_MARKER);
  return url.toString();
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
