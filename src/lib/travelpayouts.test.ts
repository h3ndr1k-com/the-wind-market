import { describe, it, expect } from "vitest";
import { pickMonthWindows, type TpRow } from "./travelpayouts";

const row = (
  depart: string,
  ret: string,
  price: number,
  transfers = 0,
  returnTransfers = 0,
): TpRow => ({
  price,
  departure_at: `${depart}T10:00:00+03:00`,
  return_at: `${ret}T18:00:00+03:00`,
  transfers,
  return_transfers: returnTransfers,
  link: "/search/DUB0408GOI1",
});

const TODAY = "2026-07-16";

describe("pickMonthWindows", () => {
  it("keeps only trips matching the requested length within tolerance", () => {
    const rows = [
      row("2026-08-04", "2026-08-11", 500), // 7 days — keep
      row("2026-08-10", "2026-08-24", 450), // 14 days — drop
      row("2026-08-15", "2026-08-21", 480), // 6 days — keep (±2)
      row("2026-08-20", "2026-08-23", 400), // 3 days — drop
    ];
    const wins = pickMonthWindows(rows, 7, { todayYmd: TODAY });
    expect(wins.map((w) => w.departDate)).toEqual(["2026-08-15", "2026-08-04"]);
  });

  it("dedupes by depart date keeping the first (cheapest) row", () => {
    const rows = [
      row("2026-08-04", "2026-08-11", 300),
      row("2026-08-04", "2026-08-11", 900),
    ];
    const wins = pickMonthWindows(rows, 7, { todayYmd: TODAY });
    expect(wins).toHaveLength(1);
    expect(wins[0].value).toBe(300);
  });

  it("respects the maxStops cap on the worst leg", () => {
    const rows = [
      row("2026-08-04", "2026-08-11", 300, 0, 2),
      row("2026-08-08", "2026-08-15", 500, 1, 0),
    ];
    const wins = pickMonthWindows(rows, 7, { todayYmd: TODAY, maxStops: 1 });
    expect(wins.map((w) => w.departDate)).toEqual(["2026-08-08"]);
  });

  it("drops departures today or earlier and malformed rows", () => {
    const rows = [
      row("2026-07-16", "2026-07-23", 200),
      row("2026-07-10", "2026-07-17", 150),
      { price: 100 } as TpRow,
      row("2026-08-04", "2026-08-11", 500),
    ];
    const wins = pickMonthWindows(rows, 7, { todayYmd: TODAY });
    expect(wins.map((w) => w.departDate)).toEqual(["2026-08-04"]);
  });

  it("returns at most `max` windows sorted by price", () => {
    const rows = [
      row("2026-08-01", "2026-08-08", 700),
      row("2026-08-08", "2026-08-15", 300),
      row("2026-08-15", "2026-08-22", 500),
      row("2026-08-22", "2026-08-29", 400),
    ];
    const wins = pickMonthWindows(rows, 7, { todayYmd: TODAY });
    expect(wins.map((w) => w.value)).toEqual([300, 400, 500]);
  });
});
