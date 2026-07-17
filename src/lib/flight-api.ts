// src/lib/flight-api.ts
// SERVER-ONLY: Never import this file from a client component or hook.
// DUFFEL_ACCESS_TOKEN is consumed here. It never leaves this module.

import { FlightPrice } from "@/types";
import { fetchAmadeusCheapestOffer } from "@/lib/amadeus";
import { convertAmount, decimalPlacesFor } from "@/lib/fx-rates";
import { logFlightPrice } from "@/lib/flight-price-history";
import { cacheTtlMs } from "@/lib/flight-cache";

// --- Config ---
const DUFFEL_BASE_URL = "https://api.duffel.com";
const DUFFEL_TOKEN = process.env.DUFFEL_ACCESS_TOKEN ?? "";
const DUFFEL_VERSION = process.env.DUFFEL_API_VERSION ?? "v2";

// Live tokens (duffel_live_*) are always honored. Test tokens (duffel_test_*)
// are honored ONLY in non-production builds so sandbox "Duffel Airways" fares
// can never leak to real users on Vercel. In dev this lets us iterate on the
// UI against real Duffel offers while a live key is pending.
const DUFFEL_IS_LIVE =
  !!DUFFEL_TOKEN &&
  (!DUFFEL_TOKEN.startsWith("duffel_test_") || process.env.NODE_ENV !== "production");

// Source-of-truth chain for live prices:
//   1. Duffel LIVE — primary. Real bookable inventory.
//   2. Amadeus Self-Service — fallback for routes Duffel doesn't cover.
//      Currently dormant: signups are closed to new indie devs (May 2026), so
//      AMADEUS_CONFIGURED is false in dev/prod until an enterprise account is
//      provisioned. Code stays wired so it activates the moment keys land.
//
// When Duffel returns no offer for a route and Amadeus is unconfigured, the
// chain falls through to mock prices in dev (no token) or "—" in prod
// (test token in prod is blocked above).
const AMADEUS_CONFIGURED = !!process.env.AMADEUS_CLIENT_ID;

// --- In-memory cache (mirrors wind-api.ts pattern) ---
interface CachedEntry {
  result: FlightPrice | null;
  reason?: string; // "no_results" | "api_error" | "mock"
  fetchedAt: number;
}

const FLIGHT_CACHE = new Map<string, CachedEntry>();
// Negative-cache TTLs are reason-aware; no-results also considers how soon
// the trip departs.
// Far-future no-inventory results are stable enough to cache for a day. Near-
// term airline inventory is volatile, especially for regional airports such
// as YGR, so those misses use a much shorter TTL and can recover during the
// same trip-planning session.
const FLIGHT_CACHE_NULL_TTL = 24 * 60 * 60 * 1000; // 24h — no inventory won't change
const FLIGHT_CACHE_NEAR_TERM_NULL_TTL = 10 * 60 * 1000; // 10m — near-term inventory changes
// Null result with reason="api_error" → 5min TTL. Duffel 503s and similar
// upstream failures are transient — caching them for 24h means a single
// hiccup blanks the deals page for the rest of the day. 5min lets the
// circuit breaker absorb a burst without trapping the user past recovery.
const FLIGHT_CACHE_ERROR_TTL = 5 * 60 * 1000; //  5m — transient; retry quickly
// Null result with reason="rate_limited" → 45s TTL. A 429 means Duffel is
// throttling us, not that the route has no inventory — blanking it for 5 min
// (api_error) left the whole deals page priceless after one burst. 45s lets the
// next visit re-quote once the burst clears.
const FLIGHT_CACHE_RATELIMIT_TTL = 45 * 1000; // 45s — throttled; recover fast

// Hard booking horizon — 6 months. Beyond this, airline inventory is
// sparse and prices are placeholder-high. Return a Skyscanner deep-link
// instead of a fabricated price that won't match what the user actually pays.
const MAX_ADVANCE_DAYS = 180;

export function noResultsCacheTtlMs(
  departDate: string,
  now = Date.now(),
): number {
  const departMs = new Date(`${departDate}T12:00:00Z`).getTime();
  const daysUntilDepart = (departMs - now) / (1000 * 60 * 60 * 24);
  return daysUntilDepart <= 30
    ? FLIGHT_CACHE_NEAR_TERM_NULL_TTL
    : FLIGHT_CACHE_NULL_TTL;
}

function ttlFor(entry: CachedEntry, departDate: string): number {
  if (entry.result !== null) return cacheTtlMs(departDate);
  if (entry.reason === "rate_limited") return FLIGHT_CACHE_RATELIMIT_TTL;
  if (entry.reason === "api_error") return FLIGHT_CACHE_ERROR_TTL;
  if (entry.reason === "no_results") return noResultsCacheTtlMs(departDate);
  return FLIGHT_CACHE_NULL_TTL;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// --- In-process Duffel concurrency semaphore ---
// A cold /deals origin fans route misses into per-route lookups; each route
// is 1-3 Duffel searches. Unbounded, that burst blows through Duffel's real
// budget (~10-15 searches/min on the live token — measured; NOT the ~120/min
// this was originally sized for) and everything 429s. Capping concurrent
// searches at 3 paces the burst so retry budgets survive. The client also
// wave-batches the cold /deals fan-out (COLD_PRICE_WAVE in DealsClient) so the
// page never releases more routes at once than this budget can absorb. The
// slot is held across a
// search's 429 backoff on purpose — while Duffel throttles us, in-flight
// pacing should slow down too. NOTE: this bounds per-instance only (module
// state; each serverless instance gets its own cap) — fine at current scale.
const DUFFEL_MAX_CONCURRENT = 3;
let duffelActiveCount = 0;
const duffelSlotWaiters: Array<() => void> = [];

async function acquireDuffelSlot(): Promise<void> {
  if (duffelActiveCount < DUFFEL_MAX_CONCURRENT) {
    duffelActiveCount++;
    return;
  }
  await new Promise<void>((resolve) => duffelSlotWaiters.push(resolve));
  // Slot was handed off directly by releaseDuffelSlot — count already ours.
}

function releaseDuffelSlot(): void {
  const next = duffelSlotWaiters.shift();
  if (next) {
    next(); // transfer the slot without decrementing
  } else {
    duffelActiveCount--;
  }
}

// Monotonically increasing call counter for OBS-01 logging.
let callCount = 0;

// --- Cache key builder ---
function buildCacheKey(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string
): string {
  return [origin, destination, depart, returnDate ?? "OW", adults, currency]
    .join("|")
    .toUpperCase();
}

// Parses Duffel's ISO 8601 duration ("PT13H45M") to total minutes.
// Returns undefined for missing/malformed input — callers leave the field unset
// rather than show a misleading "0h 0m".
function parseDurationToMinutes(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/);
  if (!m) return undefined;
  const hours = m[1] ? Number(m[1]) : 0;
  const minutes = m[2] ? Number(m[2]) : 0;
  return hours * 60 + minutes;
}

// --- Skyscanner deep-link builder ---
// Duffel doesn't provide booking links — we deep-link out to Skyscanner.
// URL format: https://www.skyscanner.net/transport/flights/{from}/{to}/{YYMMDD}/{YYMMDD}/
//
// nonstopOnly appends ?preferdirects=true so the clicked-through Skyscanner
// search matches a nonstop in-app selection. Skyscanner has no "max 1 stop"
// param — nonstop is the only enforceable tier; for 1/2/any we leave the link
// unfiltered and let the in-app data stay the source of truth.
export function buildSkyscannerUrl(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  nonstopOnly?: boolean,
): string {
  const fmt = (d: string) => d.slice(2).replace(/-/g, ""); // "2026-06-01" → "260601"
  const base = `https://www.skyscanner.net/transport/flights/${origin.toLowerCase()}/${destination.toLowerCase()}/${fmt(depart)}`;
  const path = returnDate ? `${base}/${fmt(returnDate)}/` : `${base}/`;
  return nonstopOnly ? `${path}?preferdirects=true` : path;
}

// Stops on a single Duffel slice = segments - 1. Returns undefined for an
// empty/missing slice so callers leave the field unset rather than show 0.
export function sliceStops(
  slice: { segments?: Array<unknown> } | undefined,
): number | undefined {
  const n = slice?.segments?.length ?? 0;
  return n > 0 ? n - 1 : undefined;
}

// Duffel's max_connections request param isn't a hard guarantee — offers
// exceeding the requested cap have been observed coming back anyway (worst
// slice's real segment count > cap). This re-checks every slice client-side
// so an explicit user cap (e.g. "1 stop max") is actually enforced rather
// than trusting the request param alone.
function offerWithinCap(offer: { slices?: Array<{ segments?: Array<unknown> }> }, cap: number): boolean {
  return (offer.slices ?? []).every((s) => (sliceStops(s) ?? 0) <= cap);
}

// Depart = first segment's departure; arrival = LAST segment's arrival (not
// the first) so a connecting itinerary reports the final touchdown, not the
// first leg's arrival at the connection airport.
export function sliceEndpoints(
  slice: { segments?: Array<{ departing_at?: string; arriving_at?: string }> } | undefined,
): { departTime?: string; arrivalTime?: string } {
  const segments = slice?.segments ?? [];
  return {
    departTime: segments[0]?.departing_at,
    arrivalTime: segments[segments.length - 1]?.arriving_at,
  };
}

// --- Mock price generator ---
// Deterministic per route — same query returns the same mock price.
// Used only when no real provider is configured (Duffel/SerpAPI keys missing
// or being debugged). Marked isMock=true so the UI can warn the user.
function generateMockPrice(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  currency: string
): FlightPrice {
  const seed =
    (origin + destination + depart)
      .split("")
      .reduce((s, c) => s + c.charCodeAt(0), 0) % 400;
  // One-way mock: €120-€520. Round-trip mock: roughly 1.7× one-way (the
  // real-world ratio is closer to 1.6-1.9× depending on direction-of-travel
  // pricing tricks). Keeps the demo realistic enough to test the UI without
  // pretending it's a real fare.
  const oneWay = 120 + seed;
  const amount = (returnDate ? Math.round(oneWay * 1.7) : oneWay).toFixed(2);

  // Deterministic but believable outbound metadata so /flights doesn't show
  // "—" everywhere when running on mock prices. Real Duffel responses
  // overwrite these with actual segments.
  const carriers = [
    { name: "Air Canada", iata: "AC" },
    { name: "Lufthansa", iata: "LH" },
    { name: "TAP Air Portugal", iata: "TP" },
    { name: "United Airlines", iata: "UA" },
    { name: "Iberia", iata: "IB" },
    { name: "KLM", iata: "KL" },
  ];
  const carrier = carriers[seed % carriers.length];
  const stops = seed % 3 === 0 ? 0 : seed % 4 === 0 ? 2 : 1;
  // 5h-14h depending on route hash; rough proxy for "long-haul vs short-haul"
  const durationMin = 300 + ((seed * 7) % 540);
  // Pick a believable departure time between 06:00 and 22:00
  const hour = 6 + (seed % 16);
  const departIso = `${depart}T${String(hour).padStart(2, "0")}:${String((seed * 3) % 60).padStart(2, "0")}:00Z`;
  const arrivalMs = new Date(departIso).getTime() + durationMin * 60_000;
  const arrivalIso = new Date(arrivalMs).toISOString();

  // Same deterministic-seed shape for the return leg, offset so it doesn't
  // look identical to the outbound (different hour, slightly different stops).
  const returnStops = seed % 4 === 0 ? 0 : seed % 3 === 0 ? 2 : 1;
  const returnDurationMin = 300 + ((seed * 11) % 540);
  const returnHour = 6 + ((seed * 5) % 16);
  const returnDepartIso = returnDate
    ? `${returnDate}T${String(returnHour).padStart(2, "0")}:${String((seed * 9) % 60).padStart(2, "0")}:00Z`
    : undefined;
  const returnArrivalIso = returnDepartIso
    ? new Date(new Date(returnDepartIso).getTime() + returnDurationMin * 60_000).toISOString()
    : undefined;

  return {
    amount,
    currency,
    isRoundTrip: returnDate !== undefined,
    isMock: true,
    deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate),
    flightOfferId: `mock-${origin}-${destination}-${depart}`,
    lastTicketingDate: null,
    outboundStops: stops,
    outboundDurationMin: durationMin,
    outboundDepartTime: departIso,
    outboundArrivalTime: arrivalIso,
    ...(returnDate
      ? {
          returnStops,
          returnDurationMin,
          returnDepartTime: returnDepartIso,
          returnArrivalTime: returnArrivalIso,
        }
      : {}),
    carrier: carrier.name,
    carrierIata: carrier.iata,
  };
}

// Duffel offer shape we depend on. Optional/defensive — a future API change
// dropping a field shouldn't throw and lose the price.
interface DuffelOffer {
  id: string;
  total_amount: string;
  total_currency: string;
  expires_at?: string;
  owner?: { name?: string; iata_code?: string };
  slices?: Array<{
    duration?: string; // ISO 8601 e.g. "PT13H45M"
    segments?: Array<{
      departing_at?: string;
      arriving_at?: string;
      marketing_carrier?: { name?: string; iata_code?: string };
    }>;
  }>;
}

type DuffelSlice = {
  origin: string;
  destination: string;
  departure_date: string;
  max_connections?: number;
};

// One Duffel offer_request → cheapest-first list of offers. Throws on non-2xx
// so the caller's catch can cache the error and surface a Skyscanner deep-link.
async function duffelSearch(
  slices: DuffelSlice[],
  adults: number,
  currency: string,
  fast = false,
): Promise<DuffelOffer[]> {
  const body = JSON.stringify({
    data: {
      slices,
      passengers: Array.from({ length: adults }, () => ({ type: "adult" })),
      cabin_class: "economy",
      // Tell Duffel what currency to price offers in. Without this, prices come
      // back in the carrier's native currency (typically USD transatlantic).
      currency,
    },
  });

  // return_offers=true returns offers inline so we don't need a second call.
  // Duffel throttles bursts (429) and occasionally 5xxs; retry a few times with
  // jittered backoff (honoring Retry-After) so a transient throttle resolves
  // in-request instead of caching an empty result and blanking the card.
  // Fast mode (cold-cascade lookups): at most 1 retry with a short jittered
  // backoff (≤2s) — the client owns the second chance via its 4s retry pass.
  const maxAttempts = fast ? 2 : 3;
  await acquireDuffelSlot();
  try {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(
        `${DUFFEL_BASE_URL}/air/offer_requests?return_offers=true`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "Accept-Encoding": "gzip",
            Authorization: `Bearer ${DUFFEL_TOKEN}`,
            "Duffel-Version": DUFFEL_VERSION,
          },
          body,
        },
      );

      if (res.ok) {
        const json = (await res.json()) as { data?: { offers?: DuffelOffer[] } };
        const offers = json.data?.offers ?? [];
        // Duffel doesn't guarantee cheapest-first — sort by total_amount ascending.
        offers.sort((a, b) => parseFloat(a.total_amount) - parseFloat(b.total_amount));
        return offers;
      }

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= maxAttempts) {
        throw new Error(`Duffel API returned ${res.status}`);
      }
      // Honor Retry-After (seconds) when Duffel sends it; else exponential
      // backoff + jitter, capped so a single request never hangs too long.
      const ra = Number(res.headers.get("retry-after"));
      const waitMs = fast
        ? Number.isFinite(ra) && ra > 0
          ? Math.min(ra * 1000, 2000)
          : 600 + Math.floor(Math.random() * 900)
        : Number.isFinite(ra) && ra > 0
          ? Math.min(ra * 1000, 2000)
          : Math.min(200 * 2 ** (attempt - 1), 1200) + Math.floor(Math.random() * 150);
      await sleep(waitMs);
    }
  } finally {
    releaseDuffelSlot();
  }
}

// Round-trip offer sets smaller than this are treated as untrustworthy. Duffel
// only constructs a round-trip from carriers that serve BOTH legs, so thin
// island routes return 0–few carrier-locked nonstops at inflated prices
// (measured: YUL→PTP RT = 4 Air Canada offers @ $1357 min, while the YUL→PTP
// one-way is $221 on a 2-stop, and JFK/MIA/CDG→PTP RT = 0 offers despite rich
// one-way inventory). Below this threshold we re-price as two independent
// one-ways and take whichever total is cheaper.
const MIN_RT_OFFERS_FOR_TRUST = 8;

// Lookup tuning for the cold-cascade path (/deals per-route fallback).
// fast: single RT search only (no split-fallback pair), tighter retry budget
//   inside duffelSearch. Trade-off: a fast result on a thin route may miss the
//   cheaper one-way-split total — the warm cron / a later normal lookup
//   overwrites the cache row with the split-checked price.
// bypassRateLimitedCache: treat an L1 `rate_limited` negative entry (45s TTL)
//   as a miss. The client's single 4s retry pass sets this — without it, the
//   retry would just read back the negative entry cached by its own first
//   attempt and never reach Duffel. Deliberately keyed to the retry (not to
//   fast in general) so ordinary refresh spam still gets storm protection;
//   the concurrency semaphore bounds whatever does get through.
export interface FetchPriceOptions {
  fast?: boolean;
  bypassRateLimitedCache?: boolean;
}

// --- Main exported function ---
export async function fetchCheapestPrice(
  origin: string,
  destination: string,
  depart: string,
  returnDate: string | undefined,
  adults: number,
  currency: string,
  maxStops: number | null = null,
  opts: FetchPriceOptions = {},
): Promise<{
  price: FlightPrice | null;
  reason?: string;
  cachedAt: string;
  stale: boolean;
}> {
  // Per-slice connection cap. null (no preference) means uncapped — Duffel
  // returns its natural cheapest-first list, including 2+-stop itineraries,
  // and the real per-offer stop count is what the UI honestly labels. An
  // explicit preference (0/1/2) is clamped to Duffel's sane range and sent
  // as max_connections, so we never hand-filter offers by stop count.
  const effectiveCap =
    maxStops == null ? undefined : Math.max(0, Math.min(2, maxStops));
  // Three cache tiers, since null/0/1/2 now produce genuinely different
  // results: bare key = uncapped (the common "no preference" case), "|NS" =
  // nonstop, "|CAP1"/"|CAP2" = explicit stops cap. Must stay byte-identical
  // to flight-cache.ts's routeKey() and useFlightPricesBatch.ts's cache key.
  const cacheKeySuffix =
    effectiveCap === 0 ? "|NS" : effectiveCap != null ? `|CAP${effectiveCap}` : "";
  const cacheKey =
    buildCacheKey(origin, destination, depart, returnDate, adults, currency) +
    cacheKeySuffix;
  const now = Date.now();
  let cached = FLIGHT_CACHE.get(cacheKey);
  if (
    cached &&
    opts.bypassRateLimitedCache &&
    cached.result === null &&
    cached.reason === "rate_limited"
  ) {
    cached = undefined; // retry pass: go back to Duffel despite the 45s hold
  }

  if (cached && now - cached.fetchedAt < ttlFor(cached, depart)) {
    const ttl = ttlFor(cached, depart);
    const stale = now - cached.fetchedAt > ttl * 0.9;
    console.log(
      `[flight-api] cache_hit origin=${origin} dest=${destination} depart=${depart} age_min=${Math.round((now - cached.fetchedAt) / 60000)} ttl_h=${Math.round(ttl / 3600000)} ${cached.result === null ? "(empty)" : "(price)"}`
    );
    return {
      price: cached.result,
      reason: cached.reason,
      cachedAt: new Date(cached.fetchedAt).toISOString(),
      stale,
    };
  }

  // Horizon check — skip the API entirely for departures beyond 6 months.
  // Airlines load inventory ~330 days ahead but prices this far out are
  // unreliable; showing "from $X" for a Sept 2027 trip misleads the user.
  const daysUntilDepart =
    (new Date(depart + "T12:00:00Z").getTime() - now) / (1000 * 60 * 60 * 24);
  if (daysUntilDepart > MAX_ADVANCE_DAYS) {
    return {
      price: null,
      reason: "too_far_out",
      cachedAt: new Date(now).toISOString(),
      stale: false,
    };
  }

  // --- Fallback source: Amadeus Self-Service ---
  // Reserved for future routes Duffel doesn't cover. Currently dormant —
  // signups closed post-May 2026 — so AMADEUS_CONFIGURED is false until an
  // enterprise account is provisioned. Kept wired so it activates the moment
  // keys land. NOTE: when Amadeus is re-enabled, move the Duffel block above
  // this so Duffel stays primary.
  if (AMADEUS_CONFIGURED) {
    try {
      const offer = await fetchAmadeusCheapestOffer(
        origin,
        destination,
        depart,
        returnDate,
        adults,
        currency
      );
      if (offer) {
        // Same FX rationale as the Duffel block below: Amadeus may also
        // return offers in mixed currencies. Convert to user's preference
        // when possible; fall back to whatever Amadeus returned otherwise.
        let amAmount = offer.amount;
        let amCurrency = offer.currency;
        if (offer.currency.toUpperCase() !== currency.toUpperCase()) {
          const converted = await convertAmount(
            parseFloat(offer.amount),
            offer.currency,
            currency,
          );
          if (converted !== null && Number.isFinite(converted)) {
            amAmount = converted.toFixed(decimalPlacesFor(currency));
            amCurrency = currency;
          }
        }
        const price: FlightPrice = {
          amount: amAmount,
          currency: amCurrency,
          isRoundTrip: returnDate !== undefined,
          deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate, effectiveCap === 0),
          flightOfferId: offer.offerId,
          lastTicketingDate: offer.lastTicketingDate,
          outboundStops: offer.outboundStops,
          returnStops: offer.returnStops,
          outboundDurationMin: offer.outboundDurationMin,
          outboundDepartTime: offer.outboundDepartTime,
          carrier: offer.carrier,
          carrierIata: offer.carrierIata,
        };
        FLIGHT_CACHE.set(cacheKey, { result: price, fetchedAt: now });
        // Fire-and-forget historical log for HIST-01 deal detection.
        logFlightPrice({
          origin,
          destination,
          depart,
          returnDate,
          adults,
          currency: amCurrency,
          amount: parseFloat(amAmount),
          source: "amadeus",
        }).catch(() => {
          // swallow — already logged inside flight-price-history
        });
        return { price, cachedAt: new Date(now).toISOString(), stale: false };
      }
      // Amadeus returned null — log and fall through to Duffel as backup.
      console.log(
        `[amadeus] empty origin=${origin} dest=${destination} depart=${depart} — falling back to Duffel`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown";
      console.warn(
        `[amadeus] error origin=${origin} dest=${destination} depart=${depart} msg=${msg} — falling back to Duffel`
      );
    }
  }

  // --- No live source remaining ---
  // Three sub-cases:
  //   (a) Duffel live → fall through to the Duffel block below
  //   (b) Duffel test token → return null (sandbox data must NOT be shown
  //       to users — that's what produced "Duffel Airways $62" for routes
  //       SerpAPI/Amadeus didn't have)
  //   (c) No Duffel token at all → mock for fresh-dev convenience
  if (!DUFFEL_IS_LIVE) {
    if (DUFFEL_TOKEN) {
      // Test token present, but we refuse to surface sandbox prices.
      console.log(
        `[flight-api] no_live_source origin=${origin} dest=${destination} depart=${depart} (Duffel is test-only; not shown)`
      );
      FLIGHT_CACHE.set(cacheKey, {
        result: null,
        reason: "no_source",
        fetchedAt: now,
      });
      return {
        price: null,
        reason: "no_source",
        cachedAt: new Date(now).toISOString(),
        stale: false,
      };
    }
    // Truly nothing configured — mock so a fresh dev still sees a populated UI.
    console.log(
      `[duffel] mock=true origin=${origin} dest=${destination} depart=${depart} (no API tokens configured)`
    );
    const price = generateMockPrice(
      origin,
      destination,
      depart,
      returnDate,
      currency
    );
    FLIGHT_CACHE.set(cacheKey, {
      result: price,
      reason: "mock",
      fetchedAt: now,
    });
    return {
      price,
      reason: "mock",
      cachedAt: new Date(now).toISOString(),
      stale: false,
    };
  }

  // --- Last-resort source: Duffel LIVE (also v3 booking source) ---
  callCount++;
  const callId = callCount;
  const start = Date.now();

  try {
    // Run the RT + split-fallback selection at a given per-slice connection
    // cap. Returns the chosen offer plus the metadata the caller needs to
    // build the FlightPrice. max_connections enforces the cap per leg, so we
    // never hand-filter offers by stop count. splitReturnStops captures the
    // inbound one-way's stops (its only slice IS the return leg) — otherwise
    // the split path discards the inbound metadata entirely.
    const searchAtCap = async (
      cap: number | undefined,
    ): Promise<{
      chosen: DuffelOffer | null;
      usedSplit: boolean;
      rtCount: number;
      rtOffers: DuffelOffer[];
      splitReturnStops?: number;
      splitReturnDepartTime?: string;
      splitReturnArrivalTime?: string;
      splitReturnDurationMin?: number;
    }> => {
      const rtSlices: DuffelSlice[] = [
        { origin, destination, departure_date: depart, max_connections: cap },
      ];
      if (returnDate) {
        rtSlices.push({ origin: destination, destination: origin, departure_date: returnDate, max_connections: cap });
      }

      // Duffel's max_connections is request-side only — re-filter client-side
      // (offerWithinCap) since offers exceeding the requested cap have been
      // observed coming back anyway.
      const rtOffersRaw = await duffelSearch(rtSlices, adults, currency, opts.fast);
      const rtOffers =
        cap != null ? rtOffersRaw.filter((o) => offerWithinCap(o, cap)) : rtOffersRaw;
      const rtCount = rtOffers.length;
      let chosen: DuffelOffer | null = rtOffers[0] ?? null;
      let usedSplit = false;
      let splitReturnStops: number | undefined;
      let splitReturnDepartTime: string | undefined;
      let splitReturnArrivalTime: string | undefined;
      let splitReturnDurationMin: number | undefined;

      // One-way-split fallback. Duffel builds round-trips only from a carrier
      // serving BOTH legs, so thin destinations come back empty or carrier-
      // locked and overpriced (see MIN_RT_OFFERS_FOR_TRUST). When the RT set is
      // thin, search each leg independently and take the cheaper of {round-trip
      // total, cheapest-out + cheapest-in}. Gated on rtCount so only the routes
      // that need it pay the two extra Duffel calls. Best-effort: a leg failing
      // (429, 503) just leaves the round-trip result intact. Skipped entirely
      // in fast mode — the cold cascade needs "a price" over "the split-optimal
      // price", and the extra pair per route is what blew the Duffel budget.
      if (returnDate && !opts.fast && rtCount < MIN_RT_OFFERS_FOR_TRUST) {
        try {
          const [outOffersRaw, inOffersRaw] = await Promise.all([
            duffelSearch([{ origin, destination, departure_date: depart, max_connections: cap }], adults, currency),
            duffelSearch([{ origin: destination, destination: origin, departure_date: returnDate, max_connections: cap }], adults, currency),
          ]);
          const outOffers = cap != null ? outOffersRaw.filter((o) => offerWithinCap(o, cap)) : outOffersRaw;
          const inOffers = cap != null ? inOffersRaw.filter((o) => offerWithinCap(o, cap)) : inOffersRaw;
          const out = outOffers[0];
          const inn = inOffers[0];
          // Only sum legs priced in the same currency — mixing e.g. USD+CAD
          // totals would be nonsense. Duffel honors the requested `currency`
          // for both, so this normally holds; the guard just refuses to
          // fabricate on the edge.
          if (out && inn && out.total_currency === inn.total_currency) {
            const splitTotal = parseFloat(out.total_amount) + parseFloat(inn.total_amount);
            const rtMin = chosen ? parseFloat(chosen.total_amount) : Infinity;
            if (splitTotal < rtMin) {
              usedSplit = true;
              // The inbound one-way's single slice IS the return leg — capture
              // its stops/timing before discarding the rest of the inbound offer.
              splitReturnStops = sliceStops(inn.slices?.[0]);
              const innEndpoints = sliceEndpoints(inn.slices?.[0]);
              splitReturnDepartTime = innEndpoints.departTime;
              splitReturnArrivalTime = innEndpoints.arrivalTime;
              splitReturnDurationMin = parseDurationToMinutes(inn.slices?.[0]?.duration);
              // Synthetic offer: split total carried on the outbound leg's
              // metadata (the carrier/stops/duration the cards show reflect the
              // outbound). flightOfferId is the outbound id only — booking (v3)
              // re-quotes both.
              chosen = { ...out, total_amount: splitTotal.toFixed(2) };
            }
          }
        } catch (splitErr) {
          console.warn(
            `[duffel] split_fallback_failed origin=${origin} dest=${destination} msg=${splitErr instanceof Error ? splitErr.message : "unknown"}`,
          );
        }
      }

      return {
        chosen,
        usedSplit,
        rtCount,
        rtOffers,
        splitReturnStops,
        splitReturnDepartTime,
        splitReturnArrivalTime,
        splitReturnDurationMin,
      };
    };

    let {
      chosen,
      usedSplit,
      rtCount,
      rtOffers,
      splitReturnStops,
      splitReturnDepartTime,
      splitReturnArrivalTime,
      splitReturnDurationMin,
    } = await searchAtCap(effectiveCap);

    // Filter-else-label: nonstop was requested but the route has none. Rather
    // than dead-end on a Skyscanner deep-link, retry once at the default ≤1-stop
    // cap and label the result so the card reads honestly ("no nonstop
    // available"). Only fires when a cap was actually set and unmet.
    let stopsExceedFilter = false;
    if (!chosen && effectiveCap != null && effectiveCap < 1) {
      const retry = await searchAtCap(1);
      if (retry.chosen) {
        ({
          chosen,
          usedSplit,
          rtCount,
          rtOffers,
          splitReturnStops,
          splitReturnDepartTime,
          splitReturnArrivalTime,
          splitReturnDurationMin,
        } = retry);
        stopsExceedFilter = true;
      }
    }

    const latencyMs = Date.now() - start;

    // OBS-01 diagnostic — one structured line per quote so a future price gap is
    // debuggable without re-running: pax, cabin, currency, RT offer count + min/
    // max, whether the split fallback fired, and the chosen amount.
    const rtAmts = rtOffers.map((o) => parseFloat(o.total_amount));
    console.log(
      `[duffel] quote call#=${callId} origin=${origin} dest=${destination}` +
        ` depart=${depart} return=${returnDate ?? "OW"} pax=${adults} cabin=economy currency=${currency}` +
        ` cap=${effectiveCap} exceeded=${stopsExceedFilter} fast=${!!opts.fast}` +
        ` rt_offers=${rtCount} rt_min=${rtAmts.length ? Math.min(...rtAmts).toFixed(2) : "—"}` +
        ` rt_max=${rtAmts.length ? Math.max(...rtAmts).toFixed(2) : "—"} split=${usedSplit}` +
        ` chosen=${chosen ? parseFloat(chosen.total_amount).toFixed(2) : "—"} latency_ms=${latencyMs}`,
    );

    if (!chosen) {
      // Duffel has no inventory for this route (RT empty AND split unavailable).
      // Cache the gap and return null with reason="no_results" — the API route
      // layer attaches a Skyscanner deep-link so the chip renders "Find flights
      // on Skyscanner →" instead of fabricating an anchored "from $X" estimate.
      FLIGHT_CACHE.set(cacheKey, {
        result: null,
        reason: "no_results",
        fetchedAt: now,
      });
      return {
        price: null,
        reason: "no_results",
        cachedAt: new Date(now).toISOString(),
        stale: false,
      };
    }

    const cheapest = chosen;

    // Pull outbound-slice metadata from the cheapest offer. Optional + defensive:
    // Duffel guarantees these fields on real responses but we don't want a missing
    // key from a future API change to throw and lose the price entirely.
    const outbound = cheapest.slices?.[0];
    const segments = outbound?.segments ?? [];
    const outboundStops = segments.length > 0 ? segments.length - 1 : undefined;
    const outboundDurationMin = parseDurationToMinutes(outbound?.duration);
    const outboundEndpoints = sliceEndpoints(outbound);
    const outboundDepartTime = outboundEndpoints.departTime;
    const outboundArrivalTime = outboundEndpoints.arrivalTime;
    const marketing = segments[0]?.marketing_carrier;
    // Return-leg stops/timing. On a true round-trip offer it's slices[1]; on a
    // split offer the synthetic `chosen` only carries the outbound, so we use
    // the inbound one-way's data captured during the split.
    const returnStops = usedSplit ? splitReturnStops : sliceStops(cheapest.slices?.[1]);
    const returnDurationMin = usedSplit
      ? splitReturnDurationMin
      : parseDurationToMinutes(cheapest.slices?.[1]?.duration);
    const returnEndpoints = usedSplit
      ? { departTime: splitReturnDepartTime, arrivalTime: splitReturnArrivalTime }
      : sliceEndpoints(cheapest.slices?.[1]);
    const returnDepartTime = returnEndpoints.departTime;
    const returnArrivalTime = returnEndpoints.arrivalTime;

    // Duffel honors the request body's `currency` field as a *preference*,
    // not a guarantee. Some carriers (e.g., British Airways on transatlantic)
    // price in their fixed denomination (USD) regardless of what we ask for.
    // When that happens, convert via Frankfurter (ECB rates) so the chip
    // shows the user's chosen currency. If FX is unavailable (rate-limited,
    // unsupported currency pair), fall back to the Duffel-returned currency
    // — that's still honest, just less personalized.
    let finalAmount = cheapest.total_amount;
    let finalCurrency = cheapest.total_currency;
    if (cheapest.total_currency.toUpperCase() !== currency.toUpperCase()) {
      const converted = await convertAmount(
        parseFloat(cheapest.total_amount),
        cheapest.total_currency,
        currency,
      );
      if (converted !== null && Number.isFinite(converted)) {
        finalAmount = converted.toFixed(decimalPlacesFor(currency));
        finalCurrency = currency;
      } else {
        console.log(
          `[flight-api] fx_miss requested=${currency} duffel_returned=${cheapest.total_currency} — leaving as Duffel currency`
        );
      }
    }

    const price: FlightPrice = {
      amount: finalAmount,
      currency: finalCurrency,
      isRoundTrip: returnDate !== undefined,
      ...(usedSplit ? { isSplit: true } : {}),
      ...(stopsExceedFilter ? { stopsExceedFilter: true } : {}),
      deepLinkUrl: buildSkyscannerUrl(origin, destination, depart, returnDate, effectiveCap === 0),
      flightOfferId: cheapest.id,
      lastTicketingDate: cheapest.expires_at ?? null,
      outboundStops,
      returnStops,
      outboundDurationMin,
      returnDurationMin,
      outboundDepartTime,
      outboundArrivalTime,
      returnDepartTime,
      returnArrivalTime,
      carrier: marketing?.name ?? cheapest.owner?.name,
      carrierIata: marketing?.iata_code ?? cheapest.owner?.iata_code,
    };

    FLIGHT_CACHE.set(cacheKey, { result: price, fetchedAt: now });
    // Fire-and-forget historical log for HIST-01 deal detection.
    logFlightPrice({
      origin,
      destination,
      depart,
      returnDate,
      adults,
      currency: finalCurrency,
      amount: parseFloat(finalAmount),
      source: "duffel",
    }).catch(() => {
      // swallow — already logged inside flight-price-history
    });
    return { price, cachedAt: new Date(now).toISOString(), stale: false };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const errorMsg = err instanceof Error ? err.message : "Unknown Duffel error";
    console.error(
      `[duffel] call#=${callId} origin=${origin} dest=${destination} depart=${depart}` +
        ` cache_hit=false error="${errorMsg}" latency_ms=${latencyMs}`
    );

    // Cache the error to prevent retry storms (FLAPI-05). A 429 (Duffel
    // throttling us) gets a distinct reason + short TTL so it recovers in ~45s
    // instead of blanking the route for the full 5-min api_error window.
    const rateLimited = /\b429\b/.test(errorMsg);
    FLIGHT_CACHE.set(cacheKey, {
      result: null,
      reason: rateLimited ? "rate_limited" : "api_error",
      fetchedAt: now,
    });

    throw new Error("flight_api_unavailable");
  }
}
