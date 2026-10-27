// Shared flight booking deep-link builders (Skyscanner + Google Flights).
//
// Every Skyscanner URL in the app must go through here so origin market,
// locale and currency stay consistent (YUL → skyscanner.ca / CAD / en-CA).
// When NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID is set, dated routes use the
// Skyscanner Affiliates referral day-view entry (commission + softer captcha).

import { getAirportByIata } from "@/lib/airports";
import { currencyForAirport, FALLBACK_CURRENCY } from "@/lib/airport-currencies";

export type BookingMarket = {
  /** Hostname used in deep links, e.g. www.skyscanner.ca */
  host: string;
  /** Skyscanner market code, e.g. CA */
  market: string;
  /** BCP-47 locale, e.g. en-CA */
  locale: string;
  /** ISO 4217 currency, e.g. CAD */
  currency: string;
};

/** Default (UK/.net) — used when origin currency/country is unknown. */
const DEFAULT_MARKET: BookingMarket = {
  host: "www.skyscanner.net",
  market: "UK",
  locale: "en-GB",
  currency: "GBP",
};

/** Currency → Skyscanner market when a single TLD covers that currency. */
const MARKET_BY_CURRENCY: Record<string, BookingMarket> = {
  CAD: { host: "www.skyscanner.ca", market: "CA", locale: "en-CA", currency: "CAD" },
  USD: { host: "www.skyscanner.com", market: "US", locale: "en-US", currency: "USD" },
  GBP: { host: "www.skyscanner.net", market: "UK", locale: "en-GB", currency: "GBP" },
  AUD: { host: "www.skyscanner.com.au", market: "AU", locale: "en-AU", currency: "AUD" },
  NZD: { host: "www.skyscanner.co.nz", market: "NZ", locale: "en-NZ", currency: "NZD" },
  INR: { host: "www.skyscanner.co.in", market: "IN", locale: "en-IN", currency: "INR" },
  SGD: { host: "www.skyscanner.com.sg", market: "SG", locale: "en-SG", currency: "SGD" },
  HKD: { host: "www.skyscanner.com.hk", market: "HK", locale: "en-HK", currency: "HKD" },
  JPY: { host: "www.skyscanner.jp", market: "JP", locale: "ja-JP", currency: "JPY" },
  KRW: { host: "www.skyscanner.co.kr", market: "KR", locale: "ko-KR", currency: "KRW" },
  AED: { host: "www.skyscanner.ae", market: "AE", locale: "en-AE", currency: "AED" },
  CHF: { host: "www.skyscanner.ch", market: "CH", locale: "en-CH", currency: "CHF" },
  SEK: { host: "www.skyscanner.se", market: "SE", locale: "sv-SE", currency: "SEK" },
  NOK: { host: "www.skyscanner.no", market: "NO", locale: "nb-NO", currency: "NOK" },
  DKK: { host: "www.skyscanner.dk", market: "DK", locale: "da-DK", currency: "DKK" },
  PLN: { host: "www.skyscanner.pl", market: "PL", locale: "pl-PL", currency: "PLN" },
  TRY: { host: "www.skyscanner.com.tr", market: "TR", locale: "tr-TR", currency: "TRY" },
  BRL: { host: "www.skyscanner.com.br", market: "BR", locale: "pt-BR", currency: "BRL" },
  MXN: { host: "www.skyscanner.com.mx", market: "MX", locale: "es-MX", currency: "MXN" },
  ZAR: { host: "www.skyscanner.co.za", market: "ZA", locale: "en-ZA", currency: "ZAR" },
};

/**
 * Eurozone / multi-country currencies: pick TLD from airport country name
 * (airports.ts uses friendly names like "Germany", "France").
 */
const EUR_BY_COUNTRY: Record<string, BookingMarket> = {
  Germany: { host: "www.skyscanner.de", market: "DE", locale: "de-DE", currency: "EUR" },
  France: { host: "www.skyscanner.fr", market: "FR", locale: "fr-FR", currency: "EUR" },
  Spain: { host: "www.skyscanner.es", market: "ES", locale: "es-ES", currency: "EUR" },
  Italy: { host: "www.skyscanner.it", market: "IT", locale: "it-IT", currency: "EUR" },
  Netherlands: { host: "www.skyscanner.nl", market: "NL", locale: "nl-NL", currency: "EUR" },
  Portugal: { host: "www.skyscanner.pt", market: "PT", locale: "pt-PT", currency: "EUR" },
  Ireland: { host: "www.skyscanner.ie", market: "IE", locale: "en-IE", currency: "EUR" },
  Austria: { host: "www.skyscanner.at", market: "AT", locale: "de-AT", currency: "EUR" },
  Belgium: { host: "www.skyscanner.be", market: "BE", locale: "en-BE", currency: "EUR" },
  Greece: { host: "www.skyscanner.gr", market: "GR", locale: "el-GR", currency: "EUR" },
  Finland: { host: "www.skyscanner.fi", market: "FI", locale: "fi-FI", currency: "EUR" },
};

/** Euro fallback when country is unknown — DE is the largest Skyscanner EUR market. */
const EUR_DEFAULT: BookingMarket = {
  host: "www.skyscanner.de",
  market: "DE",
  locale: "en-GB",
  currency: "EUR",
};

function skyscannerMediaPartnerId(): string {
  return process.env.NEXT_PUBLIC_SKYSCANNER_MEDIA_PARTNER_ID ?? "";
}

/** YYMMDD path segment from ISO date (YYYY-MM-DD). */
function fmtSkyscannerDate(iso: string): string {
  return iso.slice(2).replace(/-/g, "");
}

/**
 * Resolve Skyscanner market (domain + locale + currency) from an origin IATA.
 * YUL → skyscanner.ca / CA / en-CA / CAD; BER → .de / DE / de-DE / EUR.
 */
export function marketForOrigin(originIata: string | null | undefined): BookingMarket {
  if (!originIata) return DEFAULT_MARKET;
  const upper = originIata.toUpperCase();
  const currency = currencyForAirport(upper);
  const airport = getAirportByIata(upper);

  if (currency === "EUR") {
    const byCountry = airport?.country
      ? EUR_BY_COUNTRY[airport.country]
      : undefined;
    return byCountry ?? EUR_DEFAULT;
  }

  const byCurrency = MARKET_BY_CURRENCY[currency];
  if (byCurrency) return byCurrency;

  // Unknown currency: keep .net but stamp the airport's currency when known.
  if (currency !== FALLBACK_CURRENCY || airport?.currency) {
    return {
      ...DEFAULT_MARKET,
      currency: airport?.currency ?? currency,
    };
  }
  return DEFAULT_MARKET;
}

export type BuildBookingUrlOpts = {
  origin: string;
  destination: string;
  depart?: string | null;
  returnDate?: string | null;
  /** Override currency (defaults to origin market currency). */
  currency?: string;
  /** When 0, append preferdirects=true on direct deep links. */
  maxStops?: number | null;
};

function appendMarketParams(
  url: URL,
  market: BookingMarket,
  currencyOverride?: string,
): void {
  url.searchParams.set("market", market.market);
  url.searchParams.set("locale", market.locale);
  url.searchParams.set("currency", currencyOverride ?? market.currency);
}

function skyscannerReferralDayView(
  market: BookingMarket,
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | null | undefined,
  currencyOverride?: string,
): string {
  const url = new URL(`https://${market.host}/g/referrals/v1/flights/day-view/`);
  url.searchParams.set("mediaPartnerId", skyscannerMediaPartnerId());
  url.searchParams.set("origin", origin.toLowerCase());
  url.searchParams.set("destination", destination.toLowerCase());
  url.searchParams.set("outboundDate", depart);
  if (returnDate) url.searchParams.set("inboundDate", returnDate);
  appendMarketParams(url, market, currencyOverride);
  return url.toString();
}

/**
 * Primary flight booking URL (Skyscanner). Uses the origin's market domain and
 * stamps market/locale/currency query params. When the media partner id is set
 * and dates are present, routes through the referral day-view API.
 */
export function buildBookingUrl(opts: BuildBookingUrlOpts): string {
  const origin = opts.origin.toUpperCase();
  const destination = opts.destination.toUpperCase();
  const market = marketForOrigin(origin);
  const currency = opts.currency ?? market.currency;
  const depart = opts.depart || null;
  const returnDate = opts.returnDate || null;
  const nonstopOnly = opts.maxStops === 0;

  if (depart && skyscannerMediaPartnerId()) {
    return skyscannerReferralDayView(
      market,
      origin,
      destination,
      depart,
      returnDate,
      currency,
    );
  }

  const o = origin.toLowerCase();
  const d = destination.toLowerCase();
  let path = `https://${market.host}/transport/flights/${o}/${d}/`;
  if (depart) {
    path += `${fmtSkyscannerDate(depart)}/`;
    if (returnDate) path += `${fmtSkyscannerDate(returnDate)}/`;
  }

  const url = new URL(path);
  appendMarketParams(url, market, currency);
  if (nonstopOnly) url.searchParams.set("preferdirects", "true");
  return url.toString();
}

/** Origin-less destination hub (user picks departure on Skyscanner). */
export function buildSkyscannerSearchUrl(
  destination: string,
  originForMarket?: string | null,
): string {
  const market = marketForOrigin(originForMarket ?? null);
  const url = new URL(
    `https://${market.host}/transport/flights/${destination.toLowerCase()}/`,
  );
  appendMarketParams(url, market);
  return url.toString();
}

/** Routed search without dates — Skyscanner shows the date picker. */
export function buildSkyscannerRouteUrl(
  origin: string,
  destination: string,
): string {
  return buildBookingUrl({ origin, destination });
}

/**
 * Legacy positional wrapper used by flight-api / older call sites.
 * Prefer `buildBookingUrl` for new code.
 */
export function buildSkyscannerUrl(
  origin: string,
  destination: string,
  depart: string,
  returnDate?: string | null,
  nonstopOnly?: boolean,
): string {
  return buildBookingUrl({
    origin,
    destination,
    depart,
    returnDate,
    maxStops: nonstopOnly ? 0 : undefined,
  });
}

export type BuildGoogleFlightsUrlOpts = {
  origin: string;
  destination: string;
  depart?: string | null;
  returnDate?: string | null;
  currency?: string;
};

/**
 * Secondary booking CTA — Google Flights search (no captcha wall).
 * Query shape matches Hendrik's verified form:
 *   Flights from YUL to BDS on 2026-10-27 through 2026-11-03
 */
export function buildGoogleFlightsUrl(opts: BuildGoogleFlightsUrlOpts): string {
  const origin = opts.origin.toUpperCase();
  const destination = opts.destination.toUpperCase();
  const market = marketForOrigin(origin);
  const currency = opts.currency ?? market.currency;

  let q = `Flights from ${origin} to ${destination}`;
  if (opts.depart) {
    q += ` on ${opts.depart}`;
    if (opts.returnDate) q += ` through ${opts.returnDate}`;
  }

  const url = new URL("https://www.google.com/travel/flights");
  url.searchParams.set("q", q);
  url.searchParams.set("curr", currency);
  url.searchParams.set("hl", market.locale);
  return url.toString();
}

/**
 * Hosts allowed for in-app booking anchors (XSS / open-redirect guard).
 * Includes every Skyscanner market TLD we emit plus Google Flights.
 */
export const ALLOWED_BOOKING_DOMAINS: readonly string[] = [
  "https://www.skyscanner.net",
  "https://www.skyscanner.ca",
  "https://www.skyscanner.com",
  "https://www.skyscanner.com.au",
  "https://www.skyscanner.co.nz",
  "https://www.skyscanner.co.in",
  "https://www.skyscanner.com.sg",
  "https://www.skyscanner.com.hk",
  "https://www.skyscanner.jp",
  "https://www.skyscanner.co.kr",
  "https://www.skyscanner.ae",
  "https://www.skyscanner.ch",
  "https://www.skyscanner.se",
  "https://www.skyscanner.no",
  "https://www.skyscanner.dk",
  "https://www.skyscanner.pl",
  "https://www.skyscanner.com.tr",
  "https://www.skyscanner.com.br",
  "https://www.skyscanner.com.mx",
  "https://www.skyscanner.co.za",
  "https://www.skyscanner.de",
  "https://www.skyscanner.fr",
  "https://www.skyscanner.es",
  "https://www.skyscanner.it",
  "https://www.skyscanner.nl",
  "https://www.skyscanner.pt",
  "https://www.skyscanner.ie",
  "https://www.skyscanner.at",
  "https://www.skyscanner.be",
  "https://www.skyscanner.gr",
  "https://www.skyscanner.fi",
  "https://www.google.com/travel/flights",
];

export function isAllowedBookingUrl(
  url: string | null | undefined,
): url is string {
  if (!url) return false;
  return ALLOWED_BOOKING_DOMAINS.some((d) => url.startsWith(d));
}
