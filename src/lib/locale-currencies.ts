// Browser locale → ISO 4217 currency code.
// Used as a higher-priority signal than origin airport when auto-detecting
// the user's preferred display currency in useCurrency.
//
// Why locale beats origin: the typical real scenario is a user whose card +
// bank are tied to their home country (locale), but whose origin airport
// changes per trip. Locale captures "where do I think in money," origin
// captures "where am I flying from this trip." Locale wins for display.
//
// Resolution order: full locale (en-CA) → language-only (en) → null.
// Callers fall through to origin-airport mapping when this returns null.

const FULL_LOCALE_MAP: Record<string, string> = {
  // English
  "en-US": "USD",
  "en-CA": "CAD",
  "en-GB": "GBP",
  "en-AU": "AUD",
  "en-NZ": "NZD",
  "en-IE": "EUR",
  "en-ZA": "ZAR",
  "en-IN": "INR",
  "en-SG": "SGD",
  "en-HK": "HKD",
  "en-PH": "PHP",
  // French
  "fr-CA": "CAD",
  "fr-FR": "EUR",
  "fr-BE": "EUR",
  "fr-CH": "CHF",
  // German
  "de-DE": "EUR",
  "de-AT": "EUR",
  "de-CH": "CHF",
  // Spanish
  "es-ES": "EUR",
  "es-MX": "MXN",
  "es-AR": "ARS",
  "es-CL": "CLP",
  "es-CO": "COP",
  "es-PE": "PEN",
  "es-UY": "UYU",
  // Portuguese
  "pt-BR": "BRL",
  "pt-PT": "EUR",
  // Other European
  "it-IT": "EUR",
  "nl-NL": "EUR",
  "nl-BE": "EUR",
  "sv-SE": "SEK",
  "no-NO": "NOK",
  "nb-NO": "NOK",
  "da-DK": "DKK",
  "fi-FI": "EUR",
  "is-IS": "ISK",
  "pl-PL": "PLN",
  "cs-CZ": "CZK",
  "hu-HU": "HUF",
  "ro-RO": "RON",
  "bg-BG": "BGN",
  "hr-HR": "EUR",
  "el-GR": "EUR",
  "tr-TR": "TRY",
  "ru-RU": "RUB",
  // Asia-Pacific
  "ja-JP": "JPY",
  "ko-KR": "KRW",
  "zh-CN": "CNY",
  "zh-HK": "HKD",
  "zh-TW": "TWD",
  "th-TH": "THB",
  "id-ID": "IDR",
  "ms-MY": "MYR",
  "vi-VN": "VND",
  "hi-IN": "INR",
  // Middle East
  "ar-AE": "AED",
  "ar-SA": "SAR",
  "ar-QA": "QAR",
  "ar-KW": "KWD",
  "he-IL": "ILS",
  "iw-IL": "ILS",
  // Africa
  "af-ZA": "ZAR",
  "ar-EG": "EGP",
  "ar-MA": "MAD",
};

// Fallback when only a 2-letter language code is available (no region).
// Picks the most common currency speaker of that language uses.
const LANG_ONLY_MAP: Record<string, string> = {
  en: "USD",
  fr: "EUR",
  de: "EUR",
  es: "EUR",
  pt: "EUR",
  it: "EUR",
  nl: "EUR",
  sv: "SEK",
  no: "NOK",
  nb: "NOK",
  da: "DKK",
  fi: "EUR",
  is: "ISK",
  pl: "PLN",
  cs: "CZK",
  hu: "HUF",
  ro: "RON",
  bg: "BGN",
  hr: "EUR",
  el: "EUR",
  tr: "TRY",
  ru: "RUB",
  ja: "JPY",
  ko: "KRW",
  zh: "CNY",
  th: "THB",
  id: "IDR",
  ms: "MYR",
  vi: "VND",
  hi: "INR",
  ar: "AED",
  he: "ILS",
  iw: "ILS",
  af: "ZAR",
};

/**
 * Map a BCP 47 locale string (e.g. "en-CA", "fr-FR", "ja") to an ISO 4217
 * currency code. Returns null when no mapping exists — caller should fall
 * through to a different signal (origin airport, etc.).
 *
 * Lookup is case-insensitive and tolerant of variants:
 *   - "en-US" / "en_US" / "en-us" all resolve to USD
 *   - "en-CA-x-private" matches "en-CA" by prefix
 *   - "xh-ZA" (no full match, no language fallback for "xh") returns null
 */
export function currencyForLocale(locale: string | null | undefined): string | null {
  if (!locale) return null;
  // Normalize separators and casing: BCP 47 uses hyphen, but some sources
  // emit underscores. Region (after hyphen) is conventionally upper-case.
  const normalized = locale.replace(/_/g, "-");
  const parts = normalized.split("-");
  if (parts.length === 0 || !parts[0]) return null;

  const lang = parts[0].toLowerCase();
  const region = parts[1]?.toUpperCase();
  const fullKey = region ? `${lang}-${region}` : lang;

  return FULL_LOCALE_MAP[fullKey] ?? LANG_ONLY_MAP[lang] ?? null;
}
