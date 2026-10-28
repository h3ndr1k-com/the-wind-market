// Foreign-exchange conversion for flight prices.
//
// Why this exists: the L2 price cache is canonical — every row is stored in USD
// so one row serves every reader regardless of their display currency (see
// flight-cache.ts routeKey). This module converts that USD amount into the
// user's preferred currency at the read boundary (the batch + price API routes).
// It also covers the live-fetch case: Duffel honors the offer_requests
// `currency` as a *preference*, not a guarantee, so even live prices may come
// back in a fixed carrier currency that needs converting at display time.
//
// Source: api.frankfurter.app — ECB-published rates, free, no API key, no
// rate limits worth worrying about for our volume. Rates update once per
// weekday around 16:00 CET; daily cache TTL is more than enough.
//
// Coverage: ~30 major currencies (USD, EUR, GBP, CAD, AUD, NZD, JPY, CHF,
// HKD, SGD, INR, BRL, MXN, ZAR, plus the EU + Nordic + a few Asian majors).
// Currencies outside this set (e.g., AED, SAR, MAD) return null and the
// caller falls back to the Duffel-returned currency rather than fabricating
// a rate.

import type { FlightPrice } from "@/types";
import { rateFromFxTable } from "@/lib/fx-math";

export { rateFromFxTable } from "@/lib/fx-math";

let cache: {
  rates: Record<string, number>; // amount of CURRENCY per 1 unit of base
  base: string;                   // base currency Frankfurter returned (usually EUR)
  fetchedAt: number;
} | null = null;

// In-flight promise deduplication. Without this, /deals (20+ spot cards
// fetching prices in parallel) would fire 20 simultaneous Frankfurter calls
// on a cold lambda. With the latch, only the first caller fetches; the
// rest await the same promise.
let inflight: Promise<void> | null = null;

const TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;

async function ensureFresh(): Promise<void> {
  if (cache && Date.now() - cache.fetchedAt < TTL_MS) return;
  if (inflight) return inflight;
  inflight = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch("https://api.frankfurter.app/latest", {
        signal: controller.signal,
        // Cache at the Next data layer too — survives lambda cold starts
        // and dedupes across instances on the same revalidation window.
        next: { revalidate: 21600 }, // 6h Next-cache (server-level)
      });
      if (!res.ok) return;
      const data = (await res.json()) as { base: string; rates: Record<string, number> };
      cache = { rates: data.rates, base: data.base, fetchedAt: Date.now() };
    } catch {
      // Swallow — keep stale cache if we have one. Caller handles null.
    } finally {
      clearTimeout(timeout);
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

/** Snapshot of the in-memory Frankfurter table (for /api/fx + tests). */
export async function getFxTable(): Promise<{
  base: string;
  rates: Record<string, number>;
} | null> {
  await ensureFresh();
  if (!cache) return null;
  return { base: cache.base, rates: { ...cache.rates } };
}

// Returns the multiplier so that `amountInTo = amountInFrom * rate`. Null when
// either currency is outside Frankfurter's coverage or the fetch failed and
// no cache is warm yet.
export async function getFxRate(from: string, to: string): Promise<number | null> {
  const f = from.toUpperCase();
  const t = to.toUpperCase();
  if (f === t) return 1;
  const table = await getFxTable();
  if (!table) return null;
  return rateFromFxTable(f, t, table);
}

// Convenience: convert an amount. Returns null when rate unavailable so the
// caller can decide what to do (typically: show the original currency).
export async function convertAmount(
  amount: number,
  from: string,
  to: string,
): Promise<number | null> {
  const rate = await getFxRate(from, to);
  if (rate === null) return null;
  return amount * rate;
}

// ISO 4217 currencies conventionally rendered without decimals. Used so the
// flight-api response doesn't serialize "¥1234.00" for JPY (the chip's
// Intl formatter would strip the decimals anyway, but cleaner data here
// avoids confusion in API logs + future consumers).
const ZERO_DECIMAL_CURRENCIES = new Set([
  "JPY", "KRW", "VND", "IDR", "ISK", "CLP", "COP", "HUF", "TWD",
]);

export function decimalPlacesFor(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

// Convert a canonical (USD) cached FlightPrice into the user's display currency.
// `amount` and `median90d` are converted with the same rate so the displayed
// price and its "normally $X" reference stay consistent. On an FX miss (currency
// outside Frankfurter coverage, or rates unavailable) the original price is
// returned untouched — the chip then shows USD rather than a fabricated number.
// All other fields (carrier, stops, isDeal, discountPct, deepLink…) pass through
// unchanged; isDeal/discountPct are currency-agnostic (ratio + boolean).
export async function convertFlightPrice(
  price: FlightPrice,
  target: string,
): Promise<FlightPrice> {
  const from = (price.currency || "USD").toUpperCase();
  const to = target.toUpperCase();
  if (from === to) return price;

  const amt = parseFloat(price.amount);
  if (!Number.isFinite(amt)) return price;

  const converted = await convertAmount(amt, from, to);
  if (converted === null || !Number.isFinite(converted)) return price;

  const dp = decimalPlacesFor(to);
  const next: FlightPrice = { ...price, amount: converted.toFixed(dp), currency: to };
  // Keep the USD principal so Wind Value can score the same fare the card shows
  // after a CAD/EUR convert (quotedFareUsd prefers amountUsd).
  if (
    from === "USD" &&
    (next.amountUsd == null || !Number.isFinite(next.amountUsd) || next.amountUsd <= 0)
  ) {
    next.amountUsd = amt;
  }

  if (price.median90d != null && Number.isFinite(price.median90d)) {
    const m = await convertAmount(price.median90d, from, to);
    if (m !== null && Number.isFinite(m)) next.median90d = Number(m.toFixed(dp));
  }
  return next;
}
