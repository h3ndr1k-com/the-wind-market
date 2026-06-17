// DELETE /api/alerts/[id]?email=foo@bar.com&token=... → deactivate an alert.
// Requires a valid per-email token (HMAC) so a known alert id + email can't be
// used by a third party to deactivate someone else's alert. Email is also
// matched against the stored row at the DB layer in deactivateAlert.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { deactivateAlert } from "@/lib/alerts";
import { verifyAlertToken } from "@/lib/alert-token";

const QuerySchema = z.object({
  email: z.string().email().max(320),
  token: z.string().min(1).max(128),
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

  if (!verifyAlertToken(parsed.data.email, parsed.data.token)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  try {
    await deactivateAlert(id, parsed.data.email);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Delete alert failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }
}
