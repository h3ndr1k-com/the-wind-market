import { describe, expect, it } from "vitest";
import {
  isMonotonicByDisplayedWindValue,
  orderVisibleDealRows,
} from "./deal-display-order";
import {
  rankAdjustedFare,
  type DealSortMetrics,
} from "./deal-sort";
import { calculateWindDealScore } from "./scoring";
import { fareForDealSorting } from "./destination-card-fare";

const row = (
  id: string,
  ridePct: number,
  quote: null | undefined | { amountUsd: number; stops?: number },
  estimateUsd: number,
) => ({
  destination: { id },
  ridePct,
  quote,
  estimateUsd,
});

function metricsFromMock(
  r: ReturnType<typeof row>,
): DealSortMetrics {
  const fare = fareForDealSorting(
    r.quote === undefined
      ? undefined
      : r.quote === null
        ? null
        : ({
            amount: String(r.quote.amountUsd),
            currency: "USD",
            amountUsd: r.quote.amountUsd,
            outboundStops: r.quote.stops ?? 0,
            returnStops: r.quote.stops ?? 0,
            isRoundTrip: true,
            deepLinkUrl: "",
            flightOfferId: "",
            lastTicketingDate: null,
          } as const),
    r.estimateUsd,
  );
  const score = calculateWindDealScore({
    ridePct: r.ridePct,
    flightCost:
      rankAdjustedFare(fare.flightCost, fare.stops) ?? fare.flightCost,
    discountPct: 0,
  });
  return {
    id: r.destination.id,
    name: r.destination.id,
    ridePct: r.ridePct,
    windValueSort: score.displayStars,
    discountPct: 0,
    price: fare.flightCost,
    stops: fare.stops,
  };
}

describe("orderVisibleDealRows / monotonic Wind Value", () => {
  it("re-sorts the visible cohort when a live fare changes relative scores", () => {
    const estimateRows = [
      row("high-wind", 95, undefined, 1200),
      row("mid-a", 70, undefined, 400),
      row("mid-b", 68, undefined, 900),
    ];
    const estimateOrder = orderVisibleDealRows({
      cohortRows: estimateRows,
      sortMode: "windValue",
      rankedOrder: estimateRows,
      metrics: metricsFromMock,
      pageSize: 3,
    }).map((r) => r.destination.id);

    const afterFare = [
      row("high-wind", 95, null, 1200),
      row("mid-a", 70, { amountUsd: 380, stops: 0 }, 400),
      row("mid-b", 68, { amountUsd: 850, stops: 1 }, 900),
    ];
    const liveOrder = orderVisibleDealRows({
      cohortRows: afterFare,
      sortMode: "windValue",
      rankedOrder: afterFare,
      metrics: metricsFromMock,
      pageSize: 3,
    }).map((r) => r.destination.id);

    const estimateScores = estimateOrder.map((id) =>
      metricsFromMock(
        estimateRows.find((r) => r.destination.id === id)!,
      ).windValueSort,
    );
    expect(isMonotonicByDisplayedWindValue(estimateScores)).toBe(true);

    const liveScores = liveOrder.map((id) =>
      metricsFromMock(
        afterFare.find((r) => r.destination.id === id)!,
      ).windValueSort,
    );
    expect(isMonotonicByDisplayedWindValue(liveScores)).toBe(true);
    expect(liveOrder).toContain("high-wind");
  });

  it("keeps a no-fare destination in the cohort and ranks it wind-only", () => {
    const cohort = [
      row("madeleine", 100, null, 800),
      row("bonaire", 72, { amountUsd: 520, stops: 0 }, 520),
      row("buxton", 65, { amountUsd: 600, stops: 0 }, 600),
    ];
    const ordered = orderVisibleDealRows({
      cohortRows: cohort,
      sortMode: "windValue",
      rankedOrder: cohort,
      metrics: metricsFromMock,
      pageSize: 3,
    });
    expect(ordered.map((r) => r.destination.id)).toContain("madeleine");
    const scores = ordered.map((r) => metricsFromMock(r).windValueSort);
    expect(isMonotonicByDisplayedWindValue(scores)).toBe(true);
    expect(scores[0]).toBeGreaterThan(scores[1]!);
  });

  it("stays monotonic through a partial fare refresh sequence", () => {
    const base = [
      row("a", 88, undefined, 700),
      row("b", 82, undefined, 500),
      row("c", 80, undefined, 900),
      row("d", 75, undefined, 650),
    ];
    const steps: (null | undefined | { amountUsd: number; stops?: number })[][] = [
      [undefined, undefined, undefined, undefined],
      [{ amountUsd: 710, stops: 0 }, undefined, undefined, undefined],
      [
        { amountUsd: 710, stops: 0 },
        { amountUsd: 480, stops: 0 },
        undefined,
        undefined,
      ],
      [
        { amountUsd: 710, stops: 0 },
        { amountUsd: 480, stops: 0 },
        null,
        { amountUsd: 640, stops: 1 },
      ],
    ];

    for (const quotes of steps) {
      const cohort = base.map((r, i) => ({
        ...r,
        quote: quotes[i],
      }));
      const ordered = orderVisibleDealRows({
        cohortRows: cohort,
        sortMode: "windValue",
        rankedOrder: cohort,
        metrics: metricsFromMock,
        pageSize: 4,
      });
      const scores = ordered.map((r) => metricsFromMock(r).windValueSort);
      expect(isMonotonicByDisplayedWindValue(scores)).toBe(true);
    }
  });
});

describe("orderVisibleDealRows / append-only pages", () => {
  // Page one (first two rows) is weak value, page two is strong value: a
  // global sort would lift both page-two cards above everything on page one.
  const cohort = [
    row("p1-low", 60, { amountUsd: 900, stops: 0 }, 900),
    row("p1-high", 70, { amountUsd: 800, stops: 0 }, 800),
    row("p2-low", 85, { amountUsd: 500, stops: 0 }, 500),
    row("p2-high", 95, { amountUsd: 300, stops: 0 }, 300),
  ];
  const ids = (rows: ReturnType<typeof row>[]) => rows.map((r) => r.destination.id);

  it("keeps cards from Load more below the cards already shown", () => {
    const pageOne = orderVisibleDealRows({
      cohortRows: cohort.slice(0, 2),
      sortMode: "windValue",
      rankedOrder: cohort,
      metrics: metricsFromMock,
      pageSize: 2,
      pageStride: 2,
    });
    const afterLoadMore = orderVisibleDealRows({
      cohortRows: cohort,
      sortMode: "windValue",
      rankedOrder: cohort,
      metrics: metricsFromMock,
      pageSize: 4,
      pageStride: 2,
    });
    expect(ids(pageOne)).toEqual(["p1-high", "p1-low"]);
    expect(ids(afterLoadMore)).toEqual(["p1-high", "p1-low", "p2-high", "p2-low"]);
  });

  it("still sorts the whole cohort when no page stride is given", () => {
    const global = orderVisibleDealRows({
      cohortRows: cohort,
      sortMode: "windValue",
      rankedOrder: cohort,
      metrics: metricsFromMock,
      pageSize: 4,
    });
    expect(ids(global)).toEqual(["p2-high", "p2-low", "p1-high", "p1-low"]);
  });

  it("orders each page by ranked position in the other sort modes", () => {
    const ranked = [cohort[3]!, cohort[1]!, cohort[2]!, cohort[0]!];
    const ordered = orderVisibleDealRows({
      cohortRows: cohort,
      sortMode: "bestPrice",
      rankedOrder: ranked,
      metrics: metricsFromMock,
      pageSize: 4,
      pageStride: 2,
    });
    expect(ids(ordered)).toEqual(["p1-high", "p1-low", "p2-high", "p2-low"]);
  });
});
