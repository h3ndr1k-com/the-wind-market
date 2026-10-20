// SERVER-ONLY. Resolves a route's "typical" fare for deal UI: observed 90-day
// median when history exists, else Travelpayouts month baseline, else a
// distance-calibrated estimate.

import {
  getRollingMedian,
  isDeal,
  MIN_SAMPLES_FOR_DEAL,
  MEDIAN_DEAL_THRESHOLD,
  type DealInfo,
} from "@/lib/flight-price-history";
import { getBaseline, TRAVELPAYOUTS_CONFIGURED } from "@/lib/travelpayouts";
import { estimateRouteFareUsd } from "@/lib/price-estimate";

import type { TypicalSource } from "@/lib/route-typical-source";
export type { TypicalSource } from "@/lib/route-typical-source";

export interface RouteTypicalResult extends DealInfo {
  typicalSource: TypicalSource;
}

function discountFromTypical(amount: number, typical: number): number {
  if (!Number.isFinite(amount) || amount <= 0 || typical <= 0) return 0;
  return Math.max(0, Math.round(((typical - amount) / typical) * 100));
}

function monthFromDepart(departDate?: string): string {
  if (departDate && /^\d{4}-\d{2}-\d{2}$/.test(departDate)) {
    return departDate.slice(0, 7);
  }
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Typical price + deal flags for one route at a USD-denominated current fare.
 * Never throws — callers are on the hot price path.
 *
 * Observed history wins whenever a median exists (even with 1–2 samples) so
 * deal cards can show "Typical €X". Deal badges / %-discount still require
 * MIN_SAMPLES_FOR_DEAL. Baseline and distance-estimate are last resorts when
 * there is no history median at all.
 */
export async function resolveRouteTypical(
  origin: string,
  destination: string,
  amountUsd: number,
  opts?: { departDate?: string; isRoundTrip?: boolean },
): Promise<RouteTypicalResult> {
  const isRoundTrip = opts?.isRoundTrip !== false;

  try {
    const { median, sampleCount } = await getRollingMedian(origin, destination, 90);
    if (median != null && median > 0 && sampleCount >= 1) {
      const trusted = sampleCount >= MIN_SAMPLES_FOR_DEAL;
      return {
        median90d: median,
        sampleCount,
        isDeal: trusted ? isDeal(amountUsd, median, sampleCount) : false,
        discountPct: trusted ? discountFromTypical(amountUsd, median) : 0,
        typicalSource: "history",
      };
    }

    if (TRAVELPAYOUTS_CONFIGURED) {
      const month = monthFromDepart(opts?.departDate);
      const baseline = await getBaseline(origin, destination, month);
      if (baseline && baseline.typicalValue > 0) {
        const typical = baseline.typicalValue;
        const flagged = amountUsd <= MEDIAN_DEAL_THRESHOLD * typical;
        return {
          median90d: typical,
          sampleCount: 0,
          isDeal: flagged,
          discountPct: discountFromTypical(amountUsd, typical),
          typicalSource: "baseline",
        };
      }
    }

    const estimated = estimateRouteFareUsd(origin, destination, { oneWay: !isRoundTrip });
    if (estimated != null && estimated > 0) {
      return {
        median90d: estimated,
        sampleCount: 0,
        isDeal: false,
        discountPct: discountFromTypical(amountUsd, estimated),
        typicalSource: "estimate",
      };
    }

    return {
      median90d: null,
      sampleCount,
      isDeal: false,
      discountPct: 0,
      typicalSource: null,
    };
  } catch {
    return {
      median90d: null,
      sampleCount: 0,
      isDeal: false,
      discountPct: 0,
      typicalSource: null,
    };
  }
}
