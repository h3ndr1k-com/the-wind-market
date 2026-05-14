import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "wind_gate";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 90; // 90 days

export async function POST(request: Request) {
  const password = process.env.GATE_PASSWORD ?? "";
  const secret = process.env.GATE_SECRET ?? "";

  if (!password || !secret) {
    return NextResponse.json(
      { ok: false, error: "Gate not configured" },
      { status: 500 },
    );
  }

  let submitted = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    submitted = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // Timing-safe compare. Pad to equal length to avoid leaking length via
  // the exception path of timingSafeEqual.
  const expectedBuf = Buffer.from(password, "utf8");
  const submittedBuf = Buffer.from(
    submitted.padEnd(expectedBuf.length, "\0").slice(0, expectedBuf.length),
    "utf8",
  );
  const lengthsMatch = submitted.length === password.length;
  const bytesMatch =
    submittedBuf.length === expectedBuf.length &&
    timingSafeEqual(submittedBuf, expectedBuf);

  if (!lengthsMatch || !bytesMatch) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const cookieValue = createHash("sha256")
    .update(`${password}:${secret}`)
    .digest("hex");

  const response = NextResponse.json({ ok: true });
  response.cookies.set(COOKIE_NAME, cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return response;
}
