// Canonical public origin for sitemap, robots, metadata, and auth redirects.
//
// Production Vercel sends apex (thewindmarket.com) → www. Robots previously
// advertised Sitemap: https://thewindmarket.com/sitemap.xml, which 307s to www
// and listed apex <loc> URLs that also 307. Keep the canonical host on www so
// crawlers hit a 200 and loc host matches the host that serves the app.
// Preview/local: NEXT_PUBLIC_SITE_URL wins unless it is the production apex.

const PRODUCTION_APEX = "https://thewindmarket.com";
const PRODUCTION_WWW = "https://www.thewindmarket.com";

export function canonicalizeSiteUrl(url: string): string {
  const trimmed = url.replace(/\/+$/, "");
  if (
    trimmed === PRODUCTION_APEX ||
    trimmed === PRODUCTION_APEX.replace("https://", "http://")
  ) {
    return PRODUCTION_WWW;
  }
  return trimmed;
}

export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || PRODUCTION_WWW;
  return canonicalizeSiteUrl(raw);
}

export const SITE_URL = getSiteUrl();
