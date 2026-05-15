// src/lib/phone-countries.ts
// Lightweight country-code + flag list for the phone input.
// Covers the top kite-travel markets. Full E.164 validation is overkill for
// alerts — we store the whole string the user typed, prefixed with the code.

export interface PhoneCountry {
  code: string;   // ISO 3166 alpha-2, lowercased
  flag: string;   // Unicode flag emoji
  name: string;
  dial: string;   // "+1", "+44", etc.
}

export const PHONE_COUNTRIES: PhoneCountry[] = [
  { code: "ca", flag: "🇨🇦", name: "Canada", dial: "+1" },
  { code: "us", flag: "🇺🇸", name: "United States", dial: "+1" },
  { code: "mx", flag: "🇲🇽", name: "Mexico", dial: "+52" },
  { code: "gb", flag: "🇬🇧", name: "United Kingdom", dial: "+44" },
  { code: "ie", flag: "🇮🇪", name: "Ireland", dial: "+353" },
  { code: "fr", flag: "🇫🇷", name: "France", dial: "+33" },
  { code: "de", flag: "🇩🇪", name: "Germany", dial: "+49" },
  { code: "nl", flag: "🇳🇱", name: "Netherlands", dial: "+31" },
  { code: "be", flag: "🇧🇪", name: "Belgium", dial: "+32" },
  { code: "es", flag: "🇪🇸", name: "Spain", dial: "+34" },
  { code: "pt", flag: "🇵🇹", name: "Portugal", dial: "+351" },
  { code: "it", flag: "🇮🇹", name: "Italy", dial: "+39" },
  { code: "ch", flag: "🇨🇭", name: "Switzerland", dial: "+41" },
  { code: "at", flag: "🇦🇹", name: "Austria", dial: "+43" },
  { code: "dk", flag: "🇩🇰", name: "Denmark", dial: "+45" },
  { code: "se", flag: "🇸🇪", name: "Sweden", dial: "+46" },
  { code: "no", flag: "🇳🇴", name: "Norway", dial: "+47" },
  { code: "fi", flag: "🇫🇮", name: "Finland", dial: "+358" },
  { code: "pl", flag: "🇵🇱", name: "Poland", dial: "+48" },
  { code: "cz", flag: "🇨🇿", name: "Czech Republic", dial: "+420" },
  { code: "gr", flag: "🇬🇷", name: "Greece", dial: "+30" },
  { code: "tr", flag: "🇹🇷", name: "Turkey", dial: "+90" },
  { code: "ae", flag: "🇦🇪", name: "UAE", dial: "+971" },
  { code: "il", flag: "🇮🇱", name: "Israel", dial: "+972" },
  { code: "za", flag: "🇿🇦", name: "South Africa", dial: "+27" },
  { code: "eg", flag: "🇪🇬", name: "Egypt", dial: "+20" },
  { code: "ma", flag: "🇲🇦", name: "Morocco", dial: "+212" },
  { code: "br", flag: "🇧🇷", name: "Brazil", dial: "+55" },
  { code: "ar", flag: "🇦🇷", name: "Argentina", dial: "+54" },
  { code: "au", flag: "🇦🇺", name: "Australia", dial: "+61" },
  { code: "nz", flag: "🇳🇿", name: "New Zealand", dial: "+64" },
  { code: "sg", flag: "🇸🇬", name: "Singapore", dial: "+65" },
  { code: "jp", flag: "🇯🇵", name: "Japan", dial: "+81" },
  { code: "th", flag: "🇹🇭", name: "Thailand", dial: "+66" },
];

// city-airports.ts uses some shorter country aliases ("USA" / "UK") that
// don't match the formal phone-country names. Map them so deriving a dial
// from `profile.homeBase` (whose country tail comes from city-airports)
// still resolves correctly.
const COUNTRY_ALIASES: Record<string, string> = {
  USA: "United States",
  US: "United States",
  UK: "United Kingdom",
};

/**
 * Look up a phone country by free-text country name. Returns null when no
 * match exists so callers can fall through to their own default.
 */
export function phoneCountryForCountryName(
  country: string | null | undefined
): PhoneCountry | null {
  if (!country) return null;
  const trimmed = country.trim();
  const canonical = COUNTRY_ALIASES[trimmed] ?? trimmed;
  return (
    PHONE_COUNTRIES.find(
      (c) => c.name.toLowerCase() === canonical.toLowerCase()
    ) ?? null
  );
}
