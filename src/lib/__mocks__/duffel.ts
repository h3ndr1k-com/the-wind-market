// Hand-written mock of lib/duffel.ts for the deal-engine crash-test harness.
// getLiveOffer is the Layer-2 cache-miss fallback; tests seed offers via
// __setOffer and assert it's only hit on a Travelpayouts miss via __calls.
import { vi } from "vitest";
import type { LiveOffer } from "@/lib/duffel";

const offers = new Map<string, LiveOffer>();

export const __calls = { getLiveOffer: 0 };

const ck = (o: string, d: string, dep: string, ret?: string) =>
  `${o}|${d}|${dep}|${ret ?? ""}`.toUpperCase();

export function __setOffer(o: string, d: string, dep: string, ret: string | undefined, offer: LiveOffer) {
  offers.set(ck(o, d, dep, ret), offer);
}
export function __reset() {
  offers.clear();
  __calls.getLiveOffer = 0;
}

export const DUFFEL_CONFIGURED = true;
export const MAX_CONNECTIONS = 2;

export const getLiveOffer = vi.fn(
  async (o: string, d: string, dep: string, ret?: string): Promise<LiveOffer | null> => {
    __calls.getLiveOffer++;
    return offers.get(ck(o, d, dep, ret)) ?? null;
  },
);
