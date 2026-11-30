// Baseline response headers for every route. Consumed by next.config.ts.
//
// Deliberately NOT a full script/style Content-Security-Policy: the app loads
// an inline theme script, Google Fonts, Sentry, ad and analytics tags, and a
// wrong allowlist would break production silently. The CSP here only carries
// directives that cannot affect how the page itself loads.
//
// Strict-Transport-Security is left to the host (Vercel sets it).

export interface ResponseHeader {
  key: string;
  value: string;
}

export const SECURITY_HEADERS: ResponseHeader[] = [
  // Clickjacking: signed-in pages (messages, profile, alerts) must not be
  // framed by another site. X-Frame-Options covers browsers without CSP L2.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  },
  // Stop MIME sniffing of API JSON and uploaded avatars.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Send the origin only (no path or query — search URLs carry the home
  // airport and trip dates) to other sites.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The app uses geolocation (nearest airport) and nothing else here.
  {
    key: "Permissions-Policy",
    value: "geolocation=(self), camera=(), microphone=(), payment=(), usb=()",
  },
];
