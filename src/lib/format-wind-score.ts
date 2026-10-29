/** Display-only: format a 0–5 wind or flight value score with one decimal. */
export function formatWindScoreDisplay(score: number): string {
  if (!Number.isFinite(score)) return "0.0";
  const clamped = Math.max(0, Math.min(5, score));
  return (Math.round(clamped * 10) / 10).toFixed(1);
}
