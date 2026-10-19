// Minimum observations before we trust a %-vs-typical label. Below this we
// still surface the median amount when it exists (so cards aren't blank), but
// we soften the copy — a 1–2 sample median is a guess, not a deal signal.
export const MIN_SAMPLES_FOR_TYPICAL_LABEL = 3;

export function routePriceComparison(input: {
  amount: number;
  median90d?: number | null;
  sampleCount?: number;
  isMock?: boolean;
}): { typicalAmount: number; label: string; trusted: boolean } | null {
  const { amount, median90d, sampleCount = 0, isMock } = input;
  if (
    isMock ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    median90d == null ||
    !Number.isFinite(median90d) ||
    median90d <= 0
  ) {
    return null;
  }

  const trusted =
    Number.isFinite(sampleCount) && sampleCount >= MIN_SAMPLES_FOR_TYPICAL_LABEL;

  if (!trusted) {
    return {
      typicalAmount: median90d,
      label: "Limited price history",
      trusted: false,
    };
  }

  const differencePct = ((amount - median90d) / median90d) * 100;
  const roundedPct = Math.round(Math.abs(differencePct));
  return {
    typicalAmount: median90d,
    label:
      differencePct === 0
        ? "At typical price"
        : `${roundedPct === 0 ? "<1" : roundedPct}% ${differencePct < 0 ? "below" : "above"} typical`,
    trusted: true,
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
