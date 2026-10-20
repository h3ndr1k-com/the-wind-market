/** Sync cross-rate from a Frankfurter-shaped table (1 base = N currency). */
export function rateFromFxTable(
  from: string,
  to: string,
  table: { base: string; rates: Record<string, number> },
): number | null {
  const f = from.toUpperCase();
  const t = to.toUpperCase();
  if (f === t) return 1;
  const base = table.base.toUpperCase();
  const fromPerBase = f === base ? 1 : table.rates[f];
  const toPerBase = t === base ? 1 : table.rates[t];
  if (!fromPerBase || !toPerBase) return null;
  return toPerBase / fromPerBase;
}
