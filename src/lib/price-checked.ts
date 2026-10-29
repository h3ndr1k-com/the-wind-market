/** Human-readable age of a fare quote. Shared by Check flight (not deal cards). */

export function priceAgeLabel(checkedAt: string | undefined): string | null {
  if (!checkedAt) return null;
  const ageMs = Date.now() - new Date(checkedAt).getTime();
  if (!Number.isFinite(ageMs)) return null;
  const minutes = Math.max(0, Math.round(ageMs / 60_000));
  if (minutes < 2) return "Price checked just now";
  if (minutes < 60) return `Price checked ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Price checked ${hours}h ago`;
  return `Price checked ${Math.round(hours / 24)}d ago`;
}
