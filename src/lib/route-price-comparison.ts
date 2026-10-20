import type { TypicalSource } from "@/lib/route-typical-source";

// Minimum observations before we trust a %-vs-typical label. Below this we
// still surface the median amount when it exists (so cards aren't blank), but
// we soften the copy — a 1–2 sample median is a guess, not a deal signal.
export const MIN_SAMPLES_FOR_TYPICAL_LABEL = 3;

export function routePriceComparison(input: {
  amount: number;
  median90d?: number | null;
  sampleCount?: number;
  isMock?: boolean;
  typicalSource?: TypicalSource;
}): { typicalAmount: number; label: string; prefix: string } | null {
  const { amount, median90d, sampleCount = 0, isMock, typicalSource = null } = input;
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    median90d == null ||
    !Number.isFinite(median90d) ||
    median90d <= 0
  ) {
    return null;
  }

  // Infer source when the API omitted typicalSource (older fixtures / SPA cache).
  // Any positive sampleCount with a median is observed history — including the
  // 1–2 sample "Limited price history" path restored after #142 hid it.
  const source: TypicalSource =
    typicalSource ??
    (Number.isFinite(sampleCount) && sampleCount >= 1 ? "history" : null);

  // Mock/sample fares may still compare against a modeled or market typical.
  // Do not blank history-backed typicals on mocks (#142 regression).
  if (isMock && source == null) {
    return null;
  }

  // Median without an explicit source still renders — prefer history copy.
  const effective: NonNullable<TypicalSource> = source ?? "history";

  const trustedPct =
    effective === "baseline" || effective === "estimate"
      ? true
      : Number.isFinite(sampleCount) && sampleCount >= MIN_SAMPLES_FOR_TYPICAL_LABEL;

  const differencePct = ((amount - median90d) / median90d) * 100;
  const roundedPct = Math.round(Math.abs(differencePct));
  const compareLabel = !trustedPct
    ? "Limited price history"
    : differencePct === 0
      ? "At typical price"
      : `${roundedPct === 0 ? "<1" : roundedPct}% ${differencePct < 0 ? "below" : "above"} typical`;

  const prefix =
    effective === "history"
      ? "Typical observed route price"
      : effective === "baseline"
        ? "Typical route price (market data)"
        : "Typical route price (estimated)";

  return {
    typicalAmount: median90d,
    label: compareLabel,
    prefix,
  };
}

/** User-facing fallback when there is no median to compare against. */
export function typicalPriceUnavailableReason(input: {
  isMock?: boolean;
  median90d?: number | null;
  sampleCount?: number;
}): string {
  if (input.isMock) return "Sample fare · no typical baseline";
  if (input.median90d == null || !Number.isFinite(input.median90d) || input.median90d <= 0) {
    return "No typical price yet for this route";
  }
  return "Typical price unavailable";
}
