import { describe, expect, it } from "vitest";
import { DUFFEL_MAX_CONNECTIONS } from "./flight-connections";
import { MAX_CONNECTIONS_GATE } from "./scoring";

describe("DUFFEL_MAX_CONNECTIONS", () => {
  it("is 2 — product ceiling for offer search", () => {
    expect(DUFFEL_MAX_CONNECTIONS).toBe(2);
  });

  it("matches the scoring connection hard gate", () => {
    expect(MAX_CONNECTIONS_GATE).toBe(DUFFEL_MAX_CONNECTIONS);
  });
});
