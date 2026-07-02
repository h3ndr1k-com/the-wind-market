// Hand-written mock of lib/travelpayouts.ts for the deal-engine crash-test
// harness. Shapes match the real module's return types. Tests seed data via
// __setBaseline / __setCurrent and assert call counts via __calls. No network.
import { vi } from "vitest";
import type { TpBaseline, TpCurrent } from "@/lib/travelpayouts";

const baselines = new Map<string, TpBaseline>();
const currents = new Map<string, TpCurrent>();

export const __calls = { getBaseline: 0, getCurrentCached: 0 };

const bk = (o: string, d: string, m: string) => `${o}|${d}|${m}`.toUpperCase();
const ck = (o: string, d: string, dep: string, ret?: string) =>
  `${o}|${d}|${dep}|${ret ?? ""}`.toUpperCase();

export function __setBaseline(o: string, d: string, m: string, b: TpBaseline) {
  baselines.set(bk(o, d, m), b);
}
export function __setCurrent(o: string, d: string, dep: string, ret: string | undefined, c: TpCurrent) {
  currents.set(ck(o, d, dep, ret), c);
}
export function __reset() {
  baselines.clear();
  currents.clear();
  __calls.getBaseline = 0;
  __calls.getCurrentCached = 0;
}

export const TRAVELPAYOUTS_CONFIGURED = true;

export const getBaseline = vi.fn(
  async (o: string, d: string, m: string): Promise<TpBaseline | null> => {
    __calls.getBaseline++;
    return baselines.get(bk(o, d, m)) ?? null;
  },
);

export const getCurrentCached = vi.fn(
  async (o: string, d: string, dep: string, ret?: string): Promise<TpCurrent | null> => {
    __calls.getCurrentCached++;
    return currents.get(ck(o, d, dep, ret)) ?? null;
  },
);
