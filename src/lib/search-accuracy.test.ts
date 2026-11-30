import { describe, expect, it } from "vitest";
import {
  FORECAST_HORIZON_DAYS,
  canBadgeAsDeal,
  flexAnyMonthAllowed,
  liveDuffelRouteBudget,
  shouldBlockDealsOnLivePrices,
  shouldFetchLiveWind,
  windSourceForTrip,
  worldwideSearchAllowed,
} from "./search-accuracy";

describe("search accuracy policy", () => {
  it("keeps worldwide and any-month flex as first-class search", () => {
    expect(worldwideSearchAllowed()).toBe(true);
    expect(flexAnyMonthAllowed()).toBe(true);
  });

  it("uses live forecast inside 14 days and climatology beyond it", () => {
    expect(windSourceForTrip(0)).toBe("forecast");
    // forecast_days=14 covers today..today+13: day 13 is the last forecast day,
    // a trip departing on day 14 has no forecast at all.
    expect(windSourceForTrip(FORECAST_HORIZON_DAYS - 1)).toBe("forecast");
    expect(windSourceForTrip(FORECAST_HORIZON_DAYS)).toBe("climatology");
    expect(windSourceForTrip(FORECAST_HORIZON_DAYS + 1)).toBe("climatology");
    expect(windSourceForTrip(45)).toBe("climatology");
  });

  it("does not fan out Open-Meteo for far-future fixed dates", () => {
    expect(
      shouldFetchLiveWind({
        isFlexMode: false,
        daysUntilDepart: 45,
        tripFitsInForecastHorizon: false,
      }),
    ).toBe(false);
    expect(
      shouldFetchLiveWind({
        isFlexMode: false,
        daysUntilDepart: 3,
        tripFitsInForecastHorizon: true,
      }),
    ).toBe(true);
  });

  it("only live-fetches flex spots whose trip fits the forecast horizon", () => {
    expect(
      shouldFetchLiveWind({
        isFlexMode: true,
        daysUntilDepart: 20,
        tripFitsInForecastHorizon: false,
      }),
    ).toBe(false);
    expect(
      shouldFetchLiveWind({
        isFlexMode: true,
        daysUntilDepart: 2,
        tripFitsInForecastHorizon: true,
      }),
    ).toBe(true);
  });

  it("caps live Duffel at the visible page, not the catalog", () => {
    expect(liveDuffelRouteBudget(10)).toBe(10);
    expect(liveDuffelRouteBudget(10)).toBeLessThan(200);
  });

  it("never treats a modeled estimate as a deal", () => {
    expect(canBadgeAsDeal("estimate")).toBe(false);
    expect(canBadgeAsDeal("unavailable")).toBe(false);
    expect(canBadgeAsDeal("cached")).toBe(true);
    expect(canBadgeAsDeal("typical")).toBe(true);
    expect(canBadgeAsDeal("live")).toBe(true);
  });

  it("does not hold the deals grid on live prices", () => {
    expect(shouldBlockDealsOnLivePrices()).toBe(false);
  });
});
