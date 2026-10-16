export function routePriceComparison(input: {
  amount: number;
  median90d?: number | null;
  sampleCount?: number;
  isMock?: boolean;
}): { typicalAmount: number; label: string } | null {
  const { amount, median90d, sampleCount = 0, isMock } = input;
  if (
    isMock || !Number.isFinite(amount) || amount <= 0 ||
    median90d == null || !Number.isFinite(median90d) || median90d <= 0 ||
    !Number.isFinite(sampleCount) || sampleCount < 3
  ) return null;

  const differencePct = ((amount - median90d) / median90d) * 100;
  const roundedPct = Math.round(Math.abs(differencePct));
  return {
    typicalAmount: median90d,
    label: differencePct === 0
      ? "At typical price"
      : `${roundedPct === 0 ? "<1" : roundedPct}% ${differencePct < 0 ? "below" : "above"} typical`,
  };
}
