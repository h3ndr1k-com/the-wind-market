// ISO 4217 currencies offered in the Profile > Preferences picker. The list
// is curated to cover all major travel + every kite-destination currency.
// Order is roughly by global volume / kiter relevance — the picker sorts
// alphabetically by code at render time.

export interface Currency {
  code: string;   // ISO 4217 e.g. "USD"
  name: string;   // human-readable e.g. "US Dollar"
  symbol: string; // display symbol e.g. "$"
}

export const CURRENCIES: Currency[] = [
  { code: "USD", name: "US Dollar", symbol: "$" },
  { code: "EUR", name: "Euro", symbol: "€" },
  { code: "GBP", name: "British Pound", symbol: "£" },
  { code: "CAD", name: "Canadian Dollar", symbol: "C$" },
  { code: "AUD", name: "Australian Dollar", symbol: "A$" },
  { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$" },
  { code: "CHF", name: "Swiss Franc", symbol: "CHF" },
  { code: "JPY", name: "Japanese Yen", symbol: "¥" },
  { code: "CNY", name: "Chinese Yuan", symbol: "¥" },
  { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$" },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$" },
  { code: "TWD", name: "Taiwan Dollar", symbol: "NT$" },
  { code: "KRW", name: "Korean Won", symbol: "₩" },
  { code: "THB", name: "Thai Baht", symbol: "฿" },
  { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp" },
  { code: "MYR", name: "Malaysian Ringgit", symbol: "RM" },
  { code: "PHP", name: "Philippine Peso", symbol: "₱" },
  { code: "VND", name: "Vietnamese Dong", symbol: "₫" },
  { code: "INR", name: "Indian Rupee", symbol: "₹" },
  { code: "AED", name: "UAE Dirham", symbol: "د.إ" },
  { code: "SAR", name: "Saudi Riyal", symbol: "﷼" },
  { code: "QAR", name: "Qatari Riyal", symbol: "﷼" },
  { code: "KWD", name: "Kuwaiti Dinar", symbol: "د.ك" },
  { code: "OMR", name: "Omani Rial", symbol: "﷼" },
  { code: "ILS", name: "Israeli Shekel", symbol: "₪" },
  { code: "TRY", name: "Turkish Lira", symbol: "₺" },
  { code: "RUB", name: "Russian Ruble", symbol: "₽" },
  { code: "SEK", name: "Swedish Krona", symbol: "kr" },
  { code: "NOK", name: "Norwegian Krone", symbol: "kr" },
  { code: "DKK", name: "Danish Krone", symbol: "kr" },
  { code: "ISK", name: "Icelandic Króna", symbol: "kr" },
  { code: "PLN", name: "Polish Złoty", symbol: "zł" },
  { code: "CZK", name: "Czech Koruna", symbol: "Kč" },
  { code: "HUF", name: "Hungarian Forint", symbol: "Ft" },
  { code: "RON", name: "Romanian Leu", symbol: "lei" },
  { code: "BGN", name: "Bulgarian Lev", symbol: "лв" },
  { code: "HRK", name: "Croatian Kuna", symbol: "kn" },
  { code: "BRL", name: "Brazilian Real", symbol: "R$" },
  { code: "MXN", name: "Mexican Peso", symbol: "Mex$" },
  { code: "ARS", name: "Argentine Peso", symbol: "$" },
  { code: "CLP", name: "Chilean Peso", symbol: "$" },
  { code: "COP", name: "Colombian Peso", symbol: "$" },
  { code: "PEN", name: "Peruvian Sol", symbol: "S/" },
  { code: "UYU", name: "Uruguayan Peso", symbol: "$U" },
  { code: "ZAR", name: "South African Rand", symbol: "R" },
  { code: "EGP", name: "Egyptian Pound", symbol: "£" },
  { code: "MAD", name: "Moroccan Dirham", symbol: "د.م." },
  { code: "KES", name: "Kenyan Shilling", symbol: "Sh" },
  { code: "TND", name: "Tunisian Dinar", symbol: "د.ت" },
  { code: "DOP", name: "Dominican Peso", symbol: "RD$" },
  { code: "CVE", name: "Cape Verdean Escudo", symbol: "$" },
  { code: "MUR", name: "Mauritian Rupee", symbol: "₨" },
  { code: "XCD", name: "East Caribbean Dollar", symbol: "EC$" },
  { code: "XPF", name: "CFP Franc", symbol: "₣" },
  { code: "BBD", name: "Barbadian Dollar", symbol: "Bds$" },
];

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));

export function lookupCurrency(code: string): Currency | undefined {
  return BY_CODE.get(code.toUpperCase());
}

// Dollar-sign currencies that are easy to misread as USD when Intl collapses
// them to a bare "$" (common for CAD under en-CA) or a short "CA$" prefix.
// Force an unambiguous "{CODE} $N" label. USD stays locale "$N" / "US$N".
const AMBIGUOUS_DOLLAR_CODES = new Set([
  "CAD",
  "AUD",
  "NZD",
  "HKD",
  "SGD",
  "TWD",
  "MXN",
  "ARS",
  "CLP",
  "COP",
  "UYU",
  "DOP",
  "CVE",
  "XCD",
  "BBD",
  "BRL",
]);

export function usesAmbiguousDollarSymbol(code: string): boolean {
  return AMBIGUOUS_DOLLAR_CODES.has(code.toUpperCase());
}

/** Narrow no-break space between CODE and $ so "CAD $632" never wraps mid-label. */
const CODE_DOLLAR_GAP = "\u00A0";

export function formatCurrencyAmount(amount: number, code: string): string {
  const upper = code.toUpperCase();
  const rounded = Math.round(amount);

  // Montreal / Sydney / Auckland etc.: "CAD $350", never bare "$350".
  // NBSP keeps the prefix glued to $N when the flight row is squeezed.
  if (usesAmbiguousDollarSymbol(upper)) {
    try {
      const grouped = new Intl.NumberFormat(undefined, {
        maximumFractionDigits: 0,
      }).format(rounded);
      return `${upper}${CODE_DOLLAR_GAP}$${grouped}`;
    } catch {
      return `${upper}${CODE_DOLLAR_GAP}$${rounded}`;
    }
  }

  // Defer to Intl for locale-correct grouping/decimals; falls back to plain
  // "{symbol}{amount}" if Intl rejects the code.
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: upper,
      maximumFractionDigits: 0,
    }).format(rounded);
  } catch {
    const c = lookupCurrency(upper);
    return `${c?.symbol ?? upper} ${rounded}`;
  }
}
