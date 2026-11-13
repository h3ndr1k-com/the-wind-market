// Text matching for spot search boxes. Catalog `spot.country` strings are
// ASCII and pick one name per place ("Curacao", "Saint Martin"), but people
// type the other spelling ("Curaçao", "Sint Maarten", "St Maarten"). Match on
// diacritic-stripped text plus a small alias table so those queries hit.

/** Extra names a catalog country is searched under (already normalized). */
const COUNTRY_SEARCH_ALIASES: Record<string, string[]> = {
  // One island, two countries: French north (Saint Martin, Orient Bay) and
  // Dutch south (Sint Maarten, SXM airport). Either name should find both.
  "Saint Martin": ["sint maarten", "st maarten", "st. maarten", "st martin", "st. martin", "sxm"],
  "Sint Maarten": ["saint martin", "st maarten", "st. maarten", "st martin", "st. martin", "sxm"],
  "Antigua and Barbuda": ["antigua", "barbuda"],
  Bahamas: ["the bahamas"],
};

/** Lowercase, trim, strip diacritics ("Curaçao" → "curacao"). */
export function normalizeSearchText(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** True when `query` (raw user text) matches `country` or one of its aliases. */
export function countryMatchesQuery(country: string, query: string): boolean {
  const q = normalizeSearchText(query);
  if (!q) return false;
  if (normalizeSearchText(country).includes(q)) return true;
  return (COUNTRY_SEARCH_ALIASES[country] ?? []).some((alias) => alias.includes(q));
}
