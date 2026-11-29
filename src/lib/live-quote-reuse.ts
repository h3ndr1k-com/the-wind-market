// ISOMORPHIC, PURE. Shared TTL + key helpers so live=1 (Check flight) can
// reuse a young Duffel quote on the server (L1/L2) and the client
// (sessionStorage) without drifting apart.

/** Honour a live Duffel quote younger than this even when live=1 is set. */
export const LIVE_QUOTE_REUSE_TTL_MS = 15 * 60 * 1000;

export function isFreshLiveQuote(
  checkedAt: string | number | null | undefined,
  now = Date.now(),
): boolean {
  return isYoungerThan(checkedAt, LIVE_QUOTE_REUSE_TTL_MS, now);
}

/** True when a quote checked at `checkedAt` is younger than `maxAgeMs`. Unknown age → false. */
export function isYoungerThan(
  checkedAt: string | number | null | undefined,
  maxAgeMs: number,
  now = Date.now(),
): boolean {
  if (checkedAt == null) return false;
  const ms =
    typeof checkedAt === "number" ? checkedAt : new Date(checkedAt).getTime();
  if (!Number.isFinite(ms)) return false;
  const age = now - ms;
  return age >= 0 && age < maxAgeMs;
}

/** sessionStorage key for a live Check-flight quote (matches route identity). */
export function liveQuoteSessionKey(input: {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string | null;
  adults?: number;
  maxStops?: number | null;
  currency: string;
}): string {
  const origin = input.origin.toUpperCase();
  const destination = input.destination.toUpperCase();
  const adults = input.adults ?? 1;
  const stops =
    input.maxStops === 0
      ? "NS"
      : input.maxStops === 1 || input.maxStops === 2
        ? `CAP${input.maxStops}`
        : "ANY";
  const ret = input.returnDate ?? "OW";
  return `twm:liveQuote:v1:${origin}|${destination}|${input.depart}|${ret}|P${adults}|${stops}|${input.currency.toUpperCase()}`;
}

export interface LiveQuoteSessionEntry {
  /** ISO timestamp when the live quote was obtained. */
  cachedAt: string;
  /** Raw /api/flights/price JSON body (success with amount). */
  body: unknown;
}

export function readLiveQuoteSession(
  key: string,
  now = Date.now(),
): LiveQuoteSessionEntry | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveQuoteSessionEntry;
    if (!parsed?.cachedAt || parsed.body == null) return null;
    if (!isFreshLiveQuote(parsed.cachedAt, now)) {
      sessionStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeLiveQuoteSession(
  key: string,
  body: unknown,
  cachedAt = new Date().toISOString(),
): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    const entry: LiveQuoteSessionEntry = { cachedAt, body };
    sessionStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Quota / private mode — ignore; network path still works.
  }
}
