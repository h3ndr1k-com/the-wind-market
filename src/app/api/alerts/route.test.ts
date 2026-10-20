import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
const owner = vi.fn(); const create = vi.fn(); const list = vi.fn(); const remove = vi.fn();
vi.mock("@/lib/alert-owner", () => ({ requireAlertOwner: (...args: unknown[]) => owner(...args) }));
vi.mock("@/lib/alerts", () => ({ createAlert: (...args: unknown[]) => create(...args), listAlertsForUser: (...args: unknown[]) => list(...args), deactivateAlert: (...args: unknown[]) => remove(...args) }));
vi.mock("@/lib/durable-rate-limit", () => ({ consumeRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/spots-db", () => ({ getSpotBySlug: async () => ({ id: "tarifa" }) }));
import { POST, GET } from "./route";
import { DELETE } from "./[id]/route";
const body = { spotId: "tarifa", origin: "YUL", destination: "AGP", departDate: "2027-01-01", returnDate: "2027-01-08", priceThresholdUsd: 500, minWindValueStars: null };
const req = (value: unknown) => new NextRequest("http://localhost/api/alerts", { method: "POST", body: JSON.stringify(value) });
describe("account-owned alert API", () => {
  beforeEach(() => {
    vi.clearAllMocks(); owner.mockResolvedValue({ owner: { id: "user-a", email: "a@example.test" } });
    create.mockResolvedValue({ id: "alert-a" }); list.mockResolvedValue([]);
  });
  it("rejects every anonymous operation before accessing alerts", async () => {
    owner.mockResolvedValue({ response: NextResponse.json({ error: "not_authenticated" }, { status: 401 }) });
    expect((await POST(req(body))).status).toBe(401);
    expect((await GET()).status).toBe(401);
    expect((await DELETE(req(body), { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) })).status).toBe(401);
    expect(create).not.toHaveBeenCalled(); expect(list).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });
  it("rejects caller-supplied email and tokens", async () => {
    expect((await POST(req({ ...body, email: "victim@example.test" }))).status).toBe(400);
    expect((await POST(req({ ...body, token: "old-token" }))).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
  it("creates and manages only the authenticated owner and returns no bearer", async () => {
    const response = await POST(req(body));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ alert: { id: "alert-a" } });
    expect(create).toHaveBeenCalledWith(body, { id: "user-a", email: "a@example.test" });
    await GET(); expect(list).toHaveBeenCalledWith("user-a");
    const id = "00000000-0000-4000-8000-000000000001";
    await DELETE(req(body), { params: Promise.resolve({ id }) });
    expect(remove).toHaveBeenCalledWith(id, "user-a");
  });
  it("rejects impossible and reversed trip dates", async () => {
    expect((await POST(req({ ...body, departDate: "2027-02-30" }))).status).toBe(400);
    expect((await POST(req({ ...body, returnDate: "2026-01-01" }))).status).toBe(400);
  });
});
