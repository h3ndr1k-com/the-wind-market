const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** True when a spot is named after its country ("Curacao", "Curacao"). */
export function countryRepeatsName(name: string, country: string): boolean {
  return fold(name) === fold(country);
}

/**
 * "Name, Country" — or just "Name" when the country only repeats it, so
 * island nations don't read "Curacao, Curacao" / "Curacao Curacao".
 */
export function spotPlaceLabel(name: string, country: string, separator = ", "): string {
  return countryRepeatsName(name, country) ? name : `${name}${separator}${country}`;
}
