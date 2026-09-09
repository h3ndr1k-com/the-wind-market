import { NextResponse } from "next/server";

// /api/auth has no index route. Without this, Vercel serves a public
// "Files within /api/auth/" directory listing (same class as the old
// /auth leak). Child routes like /api/auth/me still work.
export async function GET() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
