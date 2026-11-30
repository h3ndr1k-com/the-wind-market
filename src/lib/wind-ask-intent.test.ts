import { describe, expect, it } from "vitest";
import { parseWindAskIntentHeuristic } from "@/lib/wind-ask-intent";

describe("parseWindAskIntentHeuristic", () => {
  const now = new Date(2026, 10, 30); // Mon 30 Nov 2026 local

  it("parses Caribbean + next week", () => {
    const intent = parseWindAskIntentHeuristic(
      "Where looks windy in the Caribbean next week?",
      { now },
    );
    expect(intent.kind).toBe("search");
    expect(intent.region).toBe("Caribbean");
    expect(intent.depart).toBe("2026-12-07"); // next Monday
    expect(intent.return).toBe("2026-12-13");
  });

  it("parses min wind floor", () => {
    const intent = parseWindAskIntentHeuristic(
      "Show me spots with at least 18 knots.",
      { now },
    );
    expect(intent.kind).toBe("search");
    expect(intent.minWindKts).toBe(18);
    expect(intent.depart).toBeTruthy();
    expect(intent.return).toBeTruthy();
  });

  it("compares prior shortlist", () => {
    const intent = parseWindAskIntentHeuristic(
      "Which of these spots has the best kite conditions?",
      {
        now,
        priorSpotIds: ["aruba", "cabarete", "le-morne"],
      },
    );
    expect(intent.kind).toBe("compare");
    expect(intent.spotIds).toEqual(["aruba", "cabarete", "le-morne"]);
  });

  it("compare follow-up reuses prior dates and wind floor", () => {
    const intent = parseWindAskIntentHeuristic(
      "Which of these spots has the best kite conditions?",
      {
        now,
        priorSpotIds: ["aruba", "cabarete", "le-morne"],
        priorDepart: "2026-12-07",
        priorReturn: "2026-12-13",
        priorMinWindKts: 18,
      },
    );
    expect(intent.kind).toBe("compare");
    expect(intent.depart).toBe("2026-12-07");
    expect(intent.return).toBe("2026-12-13");
    expect(intent.minWindKts).toBe(18);
  });

  it("asks to clarify empty input", () => {
    const intent = parseWindAskIntentHeuristic("", { now });
    expect(intent.kind).toBe("clarify");
    expect(intent.clarifyQuestion).toBeTruthy();
  });

  it("matches a catalog country", () => {
    const intent = parseWindAskIntentHeuristic("Wind in Portugal next week", {
      now,
      countries: ["Portugal", "Spain"],
    });
    expect(intent.kind).toBe("search");
    expect(intent.country).toBe("Portugal");
  });
});
