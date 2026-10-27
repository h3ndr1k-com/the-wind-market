// When Travelpayouts has a meaningfully cheaper cached/month fare than the
// Duffel (or Duffel-seeded) headline for the same route, surface it as a
// "seen from $X on other sites" hint — not as the bookable card price.

import { buildSkyscannerUrl } from "@/lib/affiliate-links";
import { convertAmount } from "@/lib/fx-rates";
import {
  TRAVELPAYOUTS_CONFIGURED,
  getBaseline,
  getCurrentCached,
  getMonthWindows,
} from "@/lib/travelpayouts";

export interface ElsewhereFromHint {
  amount: string;
  currency: string;
  deepLinkUrl: string;
}

/** Require at least this fraction cheaper (or absolute floor) to show a hint. */
const MIN_CHEAPER_RATIO = 0.08; // 8%
const MIN_CHEAPER_USD = 80;

function meaningfullyCheaper(headlineUsd: number, elsewhereUsd: number): boolean {
  if (!Number.isFinite(headlineUsd) || !Number.isFinite(elsewhereUsd)) return false;
  if (elsewhereUsd <= 0 || headlineUsd <= 0) return false;
  const saved = headlineUsd - elsewhereUsd;
  if (saved < MIN_CHEAPER_USD && saved / headlineUsd < MIN_CHEAPER_RATIO) {
    return false;
  }
  return elsewhereUsd < headlineUsd;
}

/**
 * Compare a headline USD fare to Travelpayouts for the same origin/dest/dates.
 * Returns a display-currency hint when TP is meaningfully cheaper.
 */
export async function findCheaperElsewhereHint(opts: {
  origin: string;
  destination: string;
  depart: string;
  returnDate?: string;
  headlineAmountUsd: number;
  currency: string;
  /** Skip when the headline itself already came from Travelpayouts. */
  headlineFromTravelpayouts?: boolean;
}): Promise<ElsewhereFromHint | null> {
  if (!TRAVELPAYOUTS_CONFIGURED) return null;
  if (opts.headlineFromTravelpayouts) return null;

  const origin = opts.origin.toUpperCase();
  const destination = opts.destination.toUpperCase();

  let tpUsd: number | null = null;
  let ticketLink = "";

  const current = await getCurrentCached(
    origin,
    destination,
    opts.depart,
    opts.returnDate,
  );
  if (current) {
    tpUsd = current.value;
    ticketLink = current.ticketLink;
  }

  if (tpUsd == null && opts.returnDate) {
    const tripLenDays = Math.round(
      (new Date(`${opts.returnDate}T12:00:00Z`).getTime() -
        new Date(`${opts.depart}T12:00:00Z`).getTime()) /
        86_400_000,
    );
    const windows = await getMonthWindows(
      origin,
      destination,
      opts.depart.slice(0, 7),
      tripLenDays,
    );
    const window = windows?.[0];
    if (window) {
      tpUsd = window.value;
      ticketLink = window.ticketLink;
    }
  }

  if (tpUsd == null) {
    const baseline = await getBaseline(origin, destination, opts.depart.slice(0, 7));
    if (baseline) {
      tpUsd = baseline.cheapestSeen;
    }
  }

  if (tpUsd == null || !meaningfullyCheaper(opts.headlineAmountUsd, tpUsd)) {
    return null;
  }

  const deepLinkUrl =
    ticketLink ||
    buildSkyscannerUrl(origin, destination, opts.depart, opts.returnDate);

  let amount = String(tpUsd);
  let currency = "USD";
  if (opts.currency && opts.currency.toUpperCase() !== "USD") {
    try {
      const converted = await convertAmount(tpUsd, "USD", opts.currency);
      if (converted != null && Number.isFinite(converted)) {
        amount = converted.toFixed(2);
        currency = opts.currency.toUpperCase();
      }
    } catch {
      // keep USD
    }
  } else {
    amount = tpUsd.toFixed(2);
  }

  return { amount, currency, deepLinkUrl };
}
