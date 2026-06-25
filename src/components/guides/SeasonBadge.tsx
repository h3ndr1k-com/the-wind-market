interface SeasonBadgeProps {
  months: number[];
}

const MONTH_ABBR = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function isContiguous(months: number[]): boolean {
  if (months.length < 2) return true;
  const sorted = [...months].sort((a, b) => a - b);
  const naturalGap = sorted.every((m, i) => i === 0 || m - sorted[i - 1] === 1);
  if (naturalGap) return true;
  const wrapped: number[] = [];
  const set = new Set(months);
  let start = 12;
  while (start >= 1 && set.has(start)) start--;
  for (let i = 1; i <= 12; i++) {
    const idx = ((start + i - 1) % 12) + 1;
    if (!set.has(idx)) break;
    wrapped.push(idx);
  }
  return wrapped.length === months.length;
}

function formatMonths(months: number[]): string {
  if (!months.length) return "No season";
  if (months.length === 1) return MONTH_ABBR[months[0] - 1];
  const sorted = [...months].sort((a, b) => a - b);
  if (isContiguous(sorted)) {
    const set = new Set(sorted);
    const start = sorted[0];
    let prev = 12;
    while (set.has(prev) && prev !== start - 1) {
      const next = prev === 1 ? 12 : prev - 1;
      if (!set.has(next) || next === start) break;
      prev = next;
    }
    // For wrap-around (e.g. Dec, Jan, Feb), find the head: the first month
    // whose predecessor (mod 12) is NOT in the set.
    let head = sorted[0];
    for (const m of sorted) {
      const predecessor = m === 1 ? 12 : m - 1;
      if (!set.has(predecessor)) {
        head = m;
        break;
      }
    }
    let tail = head;
    let cursor = head;
    for (let i = 0; i < 12; i++) {
      const next = cursor === 12 ? 1 : cursor + 1;
      if (!set.has(next)) break;
      tail = next;
      cursor = next;
    }
    return `${MONTH_ABBR[head - 1]}–${MONTH_ABBR[tail - 1]}`;
  }
  return sorted.map((m) => MONTH_ABBR[m - 1]).join(", ");
}

export function SeasonBadge({ months }: SeasonBadgeProps) {
  return (
    <span className="inline-flex items-center rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-primary">
      Best season: {formatMonths(months)}
    </span>
  );
}
