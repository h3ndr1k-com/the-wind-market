import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAlert } from "@/lib/alerts";

// Zod validation at the boundary — only place untrusted input enters the system.
// Supabase persistence arrives in v4; for now we validate shape and echo an id.
const AlertSchema = z.object({
  minWindValueStars: z.number().min(1).max(5),
  regions: z.array(z.string().min(1)).optional(),
  notifyOn: z.enum(["email", "push", "both"]),
});

export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = AlertSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const alert = await createAlert(parsed.data);
  return NextResponse.json({ id: alert.id }, { status: 201 });
}
