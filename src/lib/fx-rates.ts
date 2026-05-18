// Foreign-exchange conversion for flight prices.
//
// Why this exists: Duffel honors the `currency` field in offer_requests as a
// *preference*, not a guarantee. Many carriers' fares are denominated in fixed
// currencies (e.g., British Airways prices in USD on transatlantic routes),
// so Duffel returns USD even when we asked for CAD. This module converts the
// returned amount into the user's preferred currency at display time so the
// chip honors Profile > Preferences.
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

// Returns the multiplier so that `amountInTo = amountInFrom * rate`. Null when
// either currency is outside Frankfurter's coverage or the fetch failed and
// no cache is warm yet.
export async function getFxRate(from: string, to: string): Promise<number | null> {
  const f = from.toUpperCase();
  const t = to.toUpperCase();
  if (f === t) return 1;
  await ensureFresh();
  if (!cache) return null;
  const base = cache.base.toUpperCase();
  // Rates are expressed as "1 base = N CURRENCY". To cross-rate, divide:
  // amount in T per 1 unit of F = rate(F→base) * rate(base→T) = (1/rate[F]) * rate[T]
  const fromPerBase = f === base ? 1 : cache.rates[f];
  const toPerBase = t === base ? 1 : cache.rates[t];
  if (!fromPerBase || !toPerBase) return null;
  return toPerBase / fromPerBase;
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
