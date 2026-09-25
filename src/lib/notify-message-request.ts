// SERVER-ONLY: email the recipient when a 1:1 message request is created.
// Uses the same Resend wrapper as deal alerts. Recipient email comes from
// profiles (service role) with auth.users fallback — the anon session client
// cannot read another user's email.

import { createServiceClient } from "@/lib/supabase/server";
import { renderMessageRequestEmail, sendEmail, type SendEmailResult } from "@/lib/email";
import { FELLOW_KITER } from "@/lib/requester-display-name";
import { getSiteUrl } from "@/lib/site-url";

export interface NotifyMessageRequestParams {
  conversationId: string;
  recipientUserId: string;
  requesterUserId: string;
}

function isPlausibleEmail(value: string): boolean {
  if (value.length < 3 || value.length > 320) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function readEmail(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function resolveRecipientEmail(
  admin: ReturnType<typeof createServiceClient>,
  recipientUserId: string,
): Promise<{ email: string; displayName: string | null; emailSource: "auth" | "profile" | "missing" }> {
  const { data: recipient } = await admin
    .from("profiles")
    .select("email, display_name")
    .eq("user_id", recipientUserId)
    .maybeSingle();

  const profileEmail = readEmail(recipient?.email);
  const displayName =
    typeof recipient?.display_name === "string" && recipient.display_name.trim()
      ? recipient.display_name.trim()
      : null;

  const { data: authUser, error } = await admin.auth.admin.getUserById(recipientUserId);
  if (error) {
    console.error("notifyMessageRequest auth lookup failed:", error.message);
  }
  const authEmail = readEmail(authUser?.user?.email);

  // Auth email is the inbox that received the magic link — prefer it over a
  // stale or whitespace/invalid profiles.email so fallback is not skipped.
  if (isPlausibleEmail(authEmail)) {
    return { email: authEmail, displayName, emailSource: "auth" };
  }
  if (isPlausibleEmail(profileEmail)) {
    return { email: profileEmail, displayName, emailSource: "profile" };
  }
  return { email: "", displayName, emailSource: "missing" };
}

export async function notifyMessageRequest(
  params: NotifyMessageRequestParams,
): Promise<SendEmailResult> {
  const logBase = {
    conversationId: params.conversationId,
    recipientUserId: params.recipientUserId,
  };

  try {
    const admin = createServiceClient();
    const [{ email: to, displayName: recipientName, emailSource }, { data: requester }] = await Promise.all([
      resolveRecipientEmail(admin, params.recipientUserId),
      admin
        .from("profiles")
        .select("display_name")
        .eq("user_id", params.requesterUserId)
        .maybeSingle(),
    ]);

    if (!to) {
      console.warn("notifyMessageRequest skipped:", {
        ...logBase,
        ok: false,
        error: "recipient_email_missing",
        emailSource,
      });
      return { ok: false, error: "recipient_email_missing" };
    }

    const requesterName =
      typeof requester?.display_name === "string" && requester.display_name.trim()
        ? requester.display_name.trim()
        : FELLOW_KITER;

    const site = getSiteUrl();
    const acceptUrl = `${site}/login?from=${encodeURIComponent("/messages")}`;
    const { subject, html, text } = renderMessageRequestEmail({
      requesterName,
      recipientName: recipientName ?? "",
      acceptUrl,
      logoUrl: `${site}/logo-email.png`,
    });

    const result = await sendEmail({ to, subject, html, text });
    console.info("notifyMessageRequest:", {
      ...logBase,
      ok: result.ok,
      error: result.error,
      resendId: result.id,
      emailSource,
      toHost: to.includes("@") ? to.slice(to.lastIndexOf("@") + 1).toLowerCase() : "",
    });
    return result;
  } catch (err) {
    const error = err instanceof Error ? err.message : "notify_failed";
    console.error("notifyMessageRequest failed:", { ...logBase, ok: false, error });
    return { ok: false, error };
  }
}
