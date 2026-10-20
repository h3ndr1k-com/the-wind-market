import type { TypicalSource } from "@/lib/route-typical-source";

export function routePriceComparison(input: {
  amount: number;
  median90d?: number | null;
  sampleCount?: number;
  isMock?: boolean;
  typicalSource?: TypicalSource;
}): { typicalAmount: number; label: string; prefix: string } | null {
  const { amount, median90d, sampleCount = 0, isMock, typicalSource = null } = input;
  if (
    !Number.isFinite(amount) || amount <= 0 ||
    median90d == null || !Number.isFinite(median90d) || median90d <= 0
  ) return null;
  if (isMock && typicalSource !== "baseline" && typicalSource !== "estimate") {
    return null;
  }

  const source: TypicalSource =
    typicalSource ??
    (Number.isFinite(sampleCount) && sampleCount >= 3 ? "history" : null);
  if (source == null) return null;

  const differencePct = ((amount - median90d) / median90d) * 100;
  const roundedPct = Math.round(Math.abs(differencePct));
  const compareLabel =
    differencePct === 0
      ? "At typical price"
      : `${roundedPct === 0 ? "<1" : roundedPct}% ${differencePct < 0 ? "below" : "above"} typical`;

  const prefix =
    source === "history"
      ? "Typical observed route price"
      : source === "baseline"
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
