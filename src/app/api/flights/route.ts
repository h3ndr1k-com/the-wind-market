import { NextResponse } from "next/server";

// /api/flights has no index route. Without this, Vercel serves a public
// "Files within /api/flights/" directory listing. Child routes still work.
export async function GET() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
