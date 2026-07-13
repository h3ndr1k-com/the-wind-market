import { describe, it, expect } from "vitest";
import { ymdLocal } from "@/lib/utils";

// Guards the L2 price-cache key contract: trip-window dates must be the LOCAL
// calendar day everywhere. toISOString() shifted local-midnight Dates to the
// previous UTC day in UTC+ timezones (Dublin, Amsterdam, ...), so clients
// there requested Friday keys while the UTC warm cron wrote Saturday keys —
// zero cache hits, no prices. Run with TZ=Europe/Dublin to see the old bug.
describe("ymdLocal", () => {
  it("formats a local-midnight date as its local calendar day", () => {
    const d = new Date(2026, 6, 18); // Sat 2026-07-18 00:00 local
    expect(ymdLocal(d)).toBe("2026-07-18");
  });

  it("never shifts across the UTC day boundary", () => {
    const lateEvening = new Date(2026, 6, 18, 23, 30);
    const earlyMorning = new Date(2026, 6, 18, 0, 30);
    expect(ymdLocal(lateEvening)).toBe("2026-07-18");
    expect(ymdLocal(earlyMorning)).toBe("2026-07-18");
  });

  it("pads single-digit months and days", () => {
    expect(ymdLocal(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
