import { describe, it, expect } from "vitest";
import { FORECAST_INTERVALS, roseDayLabel, toForecastIntervals } from "./forecast-series";
import type { HourlyWind } from "@/types";

const hour = (time: string, kts = 15, dir = 90, gust = kts + 5): HourlyWind => ({
  time,
  windSpeedKts: kts,
  windDirectionDeg: dir,
  gustSpeedKts: gust,
});

describe("forecast-series", () => {
  it("labels a forecast day at local noon, not UTC midnight", () => {
    // 2027-01-01 is a Friday. Parsed as bare "YYYY-MM-DD" (UTC midnight) it
    // reads as Thursday 31 Dec in the Americas — the rose-slider bug.
    expect(roseDayLabel("2027-01-01", "en-US")).toBe("Friday, Jan 1");
  });

  it("keeps exactly the 3-hourly slots the table renders", () => {
    const hours = Array.from({ length: 24 }, (_, h) =>
      hour(`2027-01-01T${String(h).padStart(2, "0")}:00`),
    );
    const kept = toForecastIntervals(hours).map((h) => h.time.slice(11, 13));
    expect(kept).toEqual(FORECAST_INTERVALS.map((h) => String(h).padStart(2, "0")));
  });

  it("preserves order and ignores times that are not on a slot", () => {
    const hours = [
      hour("2027-01-01T13:00"),
      hour("2027-01-01T12:00"),
      hour("2027-01-02T00:00"),
    ];
    expect(toForecastIntervals(hours).map((h) => h.time)).toEqual([
      "2027-01-01T12:00",
      "2027-01-02T00:00",
    ]);
  });
});
