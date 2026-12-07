const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * True when the name already says the country as a whole word: "Curacao" /
 * "Curacao", "Réunion Island" / "Réunion", "Atlantis (Bonaire)" / "Bonaire".
 */
export function countryRepeatsName(name: string, country: string): boolean {
  const n = fold(name);
  const c = fold(country);
  if (!c) return false;
  return n === c || new RegExp(`(^|[^a-z0-9])${escape(c)}($|[^a-z0-9])`).test(n);
}

/**
 * "Name, Country" — or just "Name" when the country only repeats it, so
 * island nations don't read "Curacao, Curacao" / "Curacao Curacao".
 */
export function spotPlaceLabel(name: string, country: string, separator = ", "): string {
  return countryRepeatsName(name, country) ? name : `${name}${separator}${country}`;
}
