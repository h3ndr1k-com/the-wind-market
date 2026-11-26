/**
 * Build-time feature flags. Read by client components, so every flag must be
 * a NEXT_PUBLIC_* variable (inlined at build) — changing one needs a redeploy.
 */

/**
 * Flexible-date search ("any month", month picker, trip-length chips,
 * single-spot "best windows"). ON HOLD since 2026-11: one flex search fans out
 * into date-combinations × destinations and burns the Duffel free-tier quota,
 * and fixed-date accuracy comes first before promotion. The code is kept
 * intact — set NEXT_PUBLIC_FLEX_DATES_ENABLED=true and redeploy to restore it.
 *
 * While off, /deals requires a depart + return date (see
 * src/app/deals/page.tsx) and makes zero wind/flight calls until it has them.
 */
export const FLEX_DATES_ENABLED =
  process.env.NEXT_PUBLIC_FLEX_DATES_ENABLED === "true";
