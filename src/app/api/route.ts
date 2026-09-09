import { NextResponse } from "next/server";

// /api has no index route. Without this, Vercel serves a public "Files within
// /api/" directory listing of serverless functions (same class as the old
// /auth leak). Child API routes still work; the folder listing must not be public.
export async function GET() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
