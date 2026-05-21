// src/lib/flight-estimates.ts
// SERVER-ONLY: consumed by /api/flights/price via flight-api.ts.
//
// Curated "from $X" estimates for routes where Duffel has no inventory (thin
// GDS coverage — typical for small Caribbean/Pacific airports). Falls back to
// a null + Skyscanner CTA when no entry exists for the destination.
//
// Why this exists: returning fake prices erodes trust, but "—" with no signal
// kills conversion. A clearly-labeled "from €750" anchors expectations and the
// Skyscanner deep-link still sends the user to the real booking flow.
//
// Maintenance: revisit values quarterly. The `lastReviewed` field is the
// signal — anything older than 6 months should be re-checked against
// Skyscanner / Google Flights before assuming it's still in the ballpark.

import { convertAmount, decimalPlacesFor } from "@/lib/fx-rates";

export interface FlightEstimate {
  // Conservative round-trip "from" price — pick a number you wouldn't be
  // embarrassed to anchor a user with. Better to estimate high than low.
  fromRoundTrip: number;
  // Same vibe but for one-way. Roughly 60% of round-trip is a reasonable
  // default; override if a particular route is pathological (e.g., positioning
  // flights where one-way is artificially expensive).
  fromOneWay?: number;
  currency: string;             // ISO 4217, e.g. "EUR"
  // Free-form note for future-you. Common content: which hub the estimate
  // assumes, what season, why this airport falls through Duffel.
  notes?: string;
  // YYYY-MM. Used to flag stale entries during quarterly review.
  lastReviewed: string;
}

// Keyed by destination IATA (uppercase). Multiple spots can share an airport
// — e.g., all three Barbados spots hit BGI — so keying by airport avoids
// duplication.
//
// HENDRIK: this is the table you'll be editing. Add entries for any
// destination that consistently fails Duffel. Two starter entries below;
// pick the value that matches what you'd quote a friend going there.
const ESTIMATES: Record<string, FlightEstimate> = {
  // Barbados — Grantley Adams International. BA, Virgin, JetBlue serve it
  // from LHR/JFK but Duffel's NDC inventory for Caribbean leisure is patchy.
  BGI: {
    fromRoundTrip: 321,
    currency: "EUR",
    notes: "Skyscanner cheapest, European hub shoulder season.",
    lastReviewed: "2026-05",
  },

  // Bonaire — Flamingo International. KLM is the main carrier from AMS;
  // most other origins route via AMS or AUA. Duffel rarely returns offers
  // here because the route is KLM-heavy and KLM has limited NDC inventory.
  BON: {
    fromRoundTrip: 790,
    currency: "EUR",
    notes: "Skyscanner cheapest, AMS→BON via KLM direct.",
    lastReviewed: "2026-05",
  },

  // Add more destinations here as you discover Duffel gaps. Pattern:
  //   XXX: { fromRoundTrip: 800, currency: "EUR", notes: "...", lastReviewed: "YYYY-MM" },
  //
  // Candidates to consider (verify Duffel actually fails before adding):
  //   SID — Sal, Cape Verde (TUI/TAP, leisure carrier heavy)
  //   BPS — Porto Seguro, Brazil
  //   ZSA — San Salvador, Bahamas
};

// Looks up a curated estimate for the given destination and converts the
// stored currency to the user's preferred currency via Frankfurter.
// Returns null when no estimate exists (caller falls through to no-price CTA).
export async function lookupFlightEstimate(
  _origin: string,
  destination: string,
  isRoundTrip: boolean,
  currency: string
): Promise<{ amount: string; currency: string } | null> {
  const entry = ESTIMATES[destination.toUpperCase()];
  if (!entry) return null;

  // Pick the right base number for the trip shape.
  const baseAmount = isRoundTrip
    ? entry.fromRoundTrip
    : entry.fromOneWay ?? Math.round(entry.fromRoundTrip * 0.6);

  // FX-convert if the user's preferred currency differs from the stored one.
  if (entry.currency.toUpperCase() === currency.toUpperCase()) {
    return {
      amount: baseAmount.toFixed(decimalPlacesFor(currency)),
      currency: currency.toUpperCase(),
    };
  }

  const converted = await convertAmount(baseAmount, entry.currency, currency);
  if (converted === null || !Number.isFinite(converted)) {
    // FX miss — return in the stored currency rather than nothing.
    return {
      amount: baseAmount.toFixed(decimalPlacesFor(entry.currency)),
      currency: entry.currency.toUpperCase(),
    };
  }

  return {
    amount: converted.toFixed(decimalPlacesFor(currency)),
    currency: currency.toUpperCase(),
  };
}
