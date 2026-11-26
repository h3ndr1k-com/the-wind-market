/** Bound in-flight async work (Open-Meteo, etc.). */

export function createLimiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiters: Array<() => void> = [];

  return async function limit<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= max) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active += 1;
    try {
      return await fn();
    } finally {
      active -= 1;
      waiters.shift()?.();
    }
  };
}

export function inflightDedupe<T>(
  map: Map<string, Promise<T>>,
  key: string,
  start: () => Promise<T>,
): Promise<T> {
  const existing = map.get(key);
  if (existing) return existing;
  const pending = start().finally(() => {
    if (map.get(key) === pending) map.delete(key);
  });
  map.set(key, pending);
  return pending;
}

/**
 * Space calls evenly to at most `perMinute` starts per minute. Each call to
 * the returned function waits for its reserved slot. Reservations are made
 * synchronously, so concurrent callers queue in call order.
 */
export function createRatePacer(
  perMinute: number,
  clock: { now: () => number; sleep: (ms: number) => Promise<void> } = {
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  },
): () => Promise<void> {
  const intervalMs = 60_000 / Math.max(1, perMinute);
  let nextSlot = 0;
  return async function pace(): Promise<void> {
    const now = clock.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + intervalMs;
    const wait = slot - now;
    if (wait > 0) await clock.sleep(wait);
  };
}
