// DELETE /api/alerts/[id]?email=foo@bar.com → deactivate an alert.
// Email must match the stored row's email (soft auth until real auth lands).

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { deactivateAlert } from "@/lib/alerts";

const QuerySchema = z.object({
  email: z.string().email().max(320),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  const url = new URL(request.url);
  const parsed = QuerySchema.safeParse(
    Object.fromEntries(url.searchParams.entries())
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_query", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    await deactivateAlert(id, parsed.data.email);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Delete alert failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
}
