import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// An alert saved before a spot was merged or renamed stores the retired id.
// It must still be evaluated against the surviving spot and fire.

type Mail = { to: string; subject: string; html: string; text: string };
const sent: Mail[] = [];
const sendEmail = vi.fn(async (m: Mail) => {
  sent.push(m);
  return { ok: true };
});
const snoozeAlert = vi.fn(async () => {});

vi.mock("@/lib/alerts", () => ({
  listAlertsDue: vi.fn(async () => [
    {
      id: "a1",
      email: "rider@example.com",
      spotId: "sylt-germany",
      origin: "HAM",
      destination: "GWT",
      departDate: "2027-07-01",
      returnDate: "2027-07-08",
      priceThresholdUsd: 500,
      minWindValueStars: null,
    },
  ]),
  snoozeAlert: (...args: unknown[]) => snoozeAlert(...(args as [])),
}));
vi.mock("@/lib/flight-api", () => ({
  fetchCheapestPrice: vi.fn(async () => ({ price: { amount: "300", currency: "USD" } })),
}));
vi.mock("@/lib/wind-api", () => ({ fetchAllWindForecasts: vi.fn(async () => new Map()) }));
vi.mock("@/lib/email", () => ({
  renderAlertEmail: (p: { spotUrl: string }) => ({ subject: "s", html: p.spotUrl, text: p.spotUrl }),
  sendEmail: (m: Mail) => sendEmail(m),
}));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/alerts/check/route";

describe("alerts on a retired spot id", () => {
  const original = process.env.CRON_SECRET;
  beforeEach(() => {
    process.env.CRON_SECRET = "cron-test-secret";
  });
  afterEach(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });

  it("evaluates against the surviving spot and fires", async () => {
    const res = await GET(
      new NextRequest("http://localhost/api/alerts/check", {
        headers: { authorization: "Bearer cron-test-secret" },
      }),
    );
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, evaluated: 1, fired: 1, errors: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sent[0].text).toMatch(/\/spots\/sylt$/);
    expect(snoozeAlert).toHaveBeenCalledWith("a1", 3);
  });
});
