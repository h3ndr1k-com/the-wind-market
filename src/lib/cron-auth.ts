// Shared fail-closed auth for Vercel Cron / m2m endpoints.
//
// Production MUST set CRON_SECRET. Vercel Cron sends
// `Authorization: Bearer ${CRON_SECRET}` automatically when that env var is
// present. A missing secret used to trust a caller-supplied `x-vercel-cron: 1`
// header, which any client can spoof — we reject that path.
//
// Manual invocation (local, GitHub Actions) must send the same bearer.

import { timingSafeEqual } from "node:crypto";

export type CronAuthOk = { ok: true };
export type CronAuthFail = { ok: false; status: 401 | 503; error: string };
export type CronAuthResult = CronAuthOk | CronAuthFail;

function bearerMatches(header: string, secret: string): boolean {
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function authorizeCron(request: Request): CronAuthResult {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) {
    return { ok: false, status: 503, error: "cron_unconfigured" };
  }
  const header = request.headers.get("authorization") ?? "";
  if (!bearerMatches(header, secret)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return { ok: true };
}
