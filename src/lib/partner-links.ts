// Every Core Kites link on the site is built here. To add affiliate
// tracking, set CORE_TRACKING_PARAMS once (e.g. { ref: "<code>" }) and every
// blog link and banner picks it up. blog-content.test.ts forbids hard-coded
// Core URLs in blog posts so nothing bypasses this file.
export const CORE_BASE_URL = "https://corekitescanada.com/en/";

export const CORE_TRACKING_PARAMS: Readonly<Record<string, string>> = {};

// Paths checked live on corekitescanada.com (English site), 2026-12-14.
export const CORE_SECTIONS = {
  home: "",
  kites: "kites/",
  bars: "bars/",
  boards: "boards/",
  harness: "harness/",
  wings: "wings-en/",
  foils: "foils-en/",
  deals: "legacy-deals/",
} as const;

export type CoreSection = keyof typeof CORE_SECTIONS;

export function coreUrl(section: CoreSection = "home"): string {
  const url = new URL(CORE_SECTIONS[section], CORE_BASE_URL);
  for (const [key, value] of Object.entries(CORE_TRACKING_PARAMS)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}
