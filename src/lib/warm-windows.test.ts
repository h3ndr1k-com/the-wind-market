import { describe, it, expect } from "vitest";
import { dealsFirstPaintWindows } from "./warm-windows";
import {
  findSpotsBestMonths,
  flexCandidateWindows,
  FLEX_MAX_WINDIEST_DAYS,
  MIN_CLIMATOLOGY_HOURS_PER_DAY,
} from "./scoring";
import { KITE_SPOTS } from "./spots-data";
import { buildDestinations, representativeAirport } from "./destinations";
import { filterRecommendableSpots } from "./paused-countries";

const TRIP_LEN = 7;
const FLEX_HORIZON_MONTHS = 6;
const TOP_N = 30;

// priced-set === warm-set. The warm cron (dealsFirstPaintWindows) and the /deals
// page (candidateWindowsByDestination) both derive their windows from the SAME
// flexCandidateWindows helper with the SAME (spot, {peakMonth}, tripLen) args.
// This test reconstructs, for every destination the warm path emits, the exact
// window list the page would build for that destination's winning spot and
// asserts byte-equality. A drift here means warmed L2 keys wouldn't match the
// page's batch read keys → every card falls back to a live Duffel fetch.
describe("dealsFirstPaintWindows ↔ flexCandidateWindows alignment", () => {
  const warmed = dealsFirstPaintWindows(TOP_N);

  it("emits at least one window", () => {
    expect(warmed.length).toBeGreaterThan(0);
  });

  it("emits ≤3 windows per destination cluster", () => {
    // Grouping by IATA would over-count: two distinct destination clusters can
    // share one representative hub. The warm path dedups by destinationId (like
    // the page), so the per-cluster window count is what's ≤3. Reconstruct the
    // cluster→count from the same enumeration to check that.
    const perCluster = clusterWindowCounts();
    for (const count of perCluster.values()) {
      expect(count).toBeLessThanOrEqual(FLEX_MAX_WINDIEST_DAYS);
    }
  });

  // priced-set === warm-set. Rebuild the whole ordered window list the way both
  // the warm path and the page derive it — dedup by destinationId, ≤3 windows
  // from the shared flexCandidateWindows helper per cluster's winning spot — and
  // assert it equals dealsFirstPaintWindows byte-for-byte. Any drift means the
  // warmed L2 keys wouldn't match the page's batch read keys.
  it("equals the shared-helper reconstruction (priced-set === warm-set)", () => {
    const expected = reconstruct();
    expect(warmed).toEqual(expected);
  });
});

function reconstruct() {
  const eligible = filterRecommendableSpots([...KITE_SPOTS]);
  const entries = findSpotsBestMonths(
    eligible,
    FLEX_HORIZON_MONTHS,
    TRIP_LEN,
    MIN_CLIMATOLOGY_HOURS_PER_DAY,
  );
  const destById = new Map(buildDestinations(eligible).map((d) => [d.id, d]));
  const seen = new Set<string>();
  const out: Array<{ destination: string; depart: string; returnDate: string }> = [];
  for (const e of entries) {
    const destId = e.spot.destinationId ?? e.spot.id;
    if (seen.has(destId)) continue;
    const dest = destById.get(destId);
    if (!dest) continue;
    const iata = representativeAirport(dest).toUpperCase().trim();
    if (!iata) continue;
    seen.add(destId);
    const days = flexCandidateWindows(e.spot, new Set([e.monthIdx]), TRIP_LEN);
    const windows =
      days.length > 0
        ? days.map((w) => ({ depart: w.departISO, returnDate: w.returnISO }))
        : [{ depart: e.departISO, returnDate: e.returnISO }];
    for (const w of windows) out.push({ destination: iata, depart: w.depart, returnDate: w.returnDate });
    if (seen.size >= TOP_N) break;
  }
  return out;
}

function clusterWindowCounts(): Map<string, number> {
  const eligible = filterRecommendableSpots([...KITE_SPOTS]);
  const entries = findSpotsBestMonths(
    eligible,
    FLEX_HORIZON_MONTHS,
    TRIP_LEN,
    MIN_CLIMATOLOGY_HOURS_PER_DAY,
  );
  const destById = new Map(buildDestinations(eligible).map((d) => [d.id, d]));
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const e of entries) {
    const destId = e.spot.destinationId ?? e.spot.id;
    if (seen.has(destId)) continue;
    if (!destById.has(destId)) continue;
    seen.add(destId);
    const days = flexCandidateWindows(e.spot, new Set([e.monthIdx]), TRIP_LEN);
    counts.set(destId, days.length > 0 ? days.length : 1);
    if (seen.size >= TOP_N) break;
  }
  return counts;
}
