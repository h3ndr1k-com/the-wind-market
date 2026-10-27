// Pure helpers for the all-destinations card-vs-Check-flight audit.
// The script (scripts/audit-deal-prices.mjs) fetches; this module only
// compares and summarizes. No provider calls, no writes.

export interface AuditQuote {
  airport: string;
  amount: number | null;
  currency: string;
  reason?: string | null;
  outboundStops?: number | null;
}

export interface DestinationAuditRow {
  destId: string;
  destName: string;
  country: string;
  airports: string[];
  card: AuditQuote | null;
  check: AuditQuote | null;
  /** Absolute percent difference, or null when either side has no amount. */
  mismatchPct: number | null;
  noFlight: boolean;
}

export const DEFAULT_AUDIT_THRESHOLD_PCT = 5;

export function pickCheapestQuote(quotes: readonly AuditQuote[]): AuditQuote | null {
  let best: AuditQuote | null = null;
  for (const q of quotes) {
    if (q.amount == null || !Number.isFinite(q.amount) || q.amount <= 0) continue;
    if (!best || best.amount == null || q.amount < best.amount) best = q;
  }
  return best;
}

export function mismatchPct(card: number | null, check: number | null): number | null {
  if (card == null || check == null || card <= 0 || check <= 0) return null;
  return (Math.abs(card - check) / Math.min(card, check)) * 100;
}

export function rowFromQuotes(input: {
  destId: string;
  destName: string;
  country: string;
  airports: string[];
  cardQuotes: readonly AuditQuote[];
  checkQuotes: readonly AuditQuote[];
}): DestinationAuditRow {
  const card = pickCheapestQuote(input.cardQuotes);
  const check = pickCheapestQuote(input.checkQuotes);
  const noFlight =
    input.cardQuotes.length > 0 &&
    input.cardQuotes.every((q) => q.reason === "no_results" && q.amount == null) &&
    (input.checkQuotes.length === 0 ||
      input.checkQuotes.every((q) => q.reason === "no_results" && q.amount == null));
  return {
    destId: input.destId,
    destName: input.destName,
    country: input.country,
    airports: input.airports,
    card,
    check,
    mismatchPct: mismatchPct(card?.amount ?? null, check?.amount ?? null),
    noFlight,
  };
}

export function summarizeAudit(
  rows: readonly DestinationAuditRow[],
  thresholdPct = DEFAULT_AUDIT_THRESHOLD_PCT,
) {
  const mismatches = rows.filter(
    (r) => r.mismatchPct != null && r.mismatchPct > thresholdPct,
  );
  const noFlight = rows.filter((r) => r.noFlight);
  const priced = rows.filter((r) => r.card?.amount != null || r.check?.amount != null);
  return {
    destinations: rows.length,
    priced: priced.length,
    mismatches: mismatches.length,
    noFlight: noFlight.length,
    thresholdPct,
    mismatchRows: mismatches,
    noFlightRows: noFlight,
  };
}
