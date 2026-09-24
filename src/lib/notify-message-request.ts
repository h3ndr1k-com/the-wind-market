// SERVER-ONLY: email the recipient when a 1:1 message request is created.
// Uses the same Resend wrapper as deal alerts. Recipient email comes from
// profiles (service role) — the anon session client cannot read another
// user's email.

import { createServiceClient } from "@/lib/supabase/server";
import { renderMessageRequestEmail, sendEmail, type SendEmailResult } from "@/lib/email";
import { getSiteUrl } from "@/lib/site-url";

export interface NotifyMessageRequestParams {
  conversationId: string;
  recipientUserId: string;
  requesterUserId: string;
}

export async function notifyMessageRequest(
  params: NotifyMessageRequestParams,
): Promise<SendEmailResult> {
  try {
    const admin = createServiceClient();
    const [{ data: recipient }, { data: requester }] = await Promise.all([
      admin
        .from("profiles")
        .select("email, display_name")
        .eq("user_id", params.recipientUserId)
        .maybeSingle(),
      admin
        .from("profiles")
        .select("display_name")
        .eq("user_id", params.requesterUserId)
        .maybeSingle(),
    ]);

    const to = typeof recipient?.email === "string" ? recipient.email.trim() : "";
    if (!to) {
      return { ok: false, error: "recipient_email_missing" };
    }

    const requesterName =
      typeof requester?.display_name === "string" && requester.display_name.trim()
        ? requester.display_name.trim()
        : "A rider";
    const recipientName =
      typeof recipient?.display_name === "string" && recipient.display_name.trim()
        ? recipient.display_name.trim()
        : "";

    // /community is public. Linking at /messages/{id} 307s logged-out users
    // to /login?from=…, which email clients surface as a "Redirect notice".
    const site = getSiteUrl();
    const acceptUrl = `${site}/community`;
    const { subject, html, text } = renderMessageRequestEmail({
      requesterName,
      recipientName,
      acceptUrl,
      logoUrl: `${site}/logo-email.png`,
    });

    return await sendEmail({ to, subject, html, text });
  } catch (err) {
    const error = err instanceof Error ? err.message : "notify_failed";
    console.error("notifyMessageRequest failed:", error);
    return { ok: false, error };
  }
}
