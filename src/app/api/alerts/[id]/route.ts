import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { deactivateAlert } from "@/lib/alerts";
import { requireAlertOwner } from "@/lib/alert-owner";

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAlertOwner();
  if (auth.response) return auth.response;
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }
  try {
    await deactivateAlert(id, auth.owner.id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "delete_failed" }, { status: 503 });
  }
}
