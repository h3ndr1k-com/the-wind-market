/**
 * Fixed-date /deals trip for pagination specs, independent of the day the
 * suite runs.
 *
 * Trips past the 14-day forecast horizon rank on per-month climatology and
 * make no /api/wind calls, so the trip MONTH decides how many destinations
 * rank. A rolling "today + 45 days" moved the trip from late December into
 * January between runs; January ranks only ~19 destinations from the
 * worldwide pool (fewer than two pages), Load more then grew the pool to
 * n=210 instead of n=20, and the unchanged specs failed.
 *
 * Measured from YUL (destinations after hub dedupe): Jan 19, Feb 23, Mar 29,
 * Apr 38, May 55, Jun 54, Jul 43, Aug 49, Sep 56, Oct 42, Nov 31, Dec 34.
 * Skip January and February so every page-two assertion has headroom.
 */
const THIN_CLIMATOLOGY_MONTHS = new Set([0, 1]); // Jan, Feb (UTC month index)

/** Well past the forecast horizon so the page always uses climatology. */
const MIN_DAYS_OUT = 30;

export function farTripDates(tripLengthDays = 7): {
  depart: string;
  returning: string;
} {
  const earliest = new Date();
  earliest.setUTCHours(0, 0, 0, 0);
  earliest.setUTCDate(earliest.getUTCDate() + MIN_DAYS_OUT);

  // Mid-month departure, so a 7-day trip stays inside one climatology month.
  const depart = new Date(
    Date.UTC(earliest.getUTCFullYear(), earliest.getUTCMonth(), 15),
  );
  while (depart < earliest || THIN_CLIMATOLOGY_MONTHS.has(depart.getUTCMonth())) {
    depart.setUTCMonth(depart.getUTCMonth() + 1);
  }

  const returnDate = new Date(depart);
  returnDate.setUTCDate(returnDate.getUTCDate() + tripLengthDays);
  return {
    depart: depart.toISOString().slice(0, 10),
    returning: returnDate.toISOString().slice(0, 10),
  };
}
