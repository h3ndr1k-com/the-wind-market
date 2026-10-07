/** sessionStorage key read by ConversationClient after starting/retrying a request. */
export const MESSAGE_REQUEST_EMAIL_NOTICE_KEY = "messageRequestEmailNotice";

export type MessageRequestEmailResult = {
  emailSent?: boolean;
  emailError?: string;
};

/**
 * User-facing copy after POST /api/messages/conversations (create or pending retry).
 * Returns null when there is nothing useful to show.
 */
export function messageRequestEmailNotice(
  result: MessageRequestEmailResult,
): string | null {
  if (result.emailSent === true) {
    return "Email sent — we notified them about your chat request.";
  }
  if (result.emailSent !== false) return null;

  const err = result.emailError ?? "";
  if (err === "notify_rate_limited") {
    return "Already emailed them recently — wait about a minute, or ask them to open Chat.";
  }
  if (err === "recipient_email_missing") {
    return "Request saved — we couldn't find their email. Ask them to open Chat in the app.";
  }
  if (err === "RESEND_FROM_TEST_DOMAIN") {
    return "Request saved — outgoing email is still on Resend's test sender, so only the account owner can receive it. Ask them to open Chat to accept.";
  }
  return "Request saved — we couldn't email them. Ask them to open Chat to accept.";
}

export function storeMessageRequestEmailNotice(
  result: MessageRequestEmailResult,
): void {
  const notice = messageRequestEmailNotice(result);
  if (!notice) return;
  try {
    sessionStorage.setItem(MESSAGE_REQUEST_EMAIL_NOTICE_KEY, notice);
  } catch {
    // ignore quota / private mode
  }
}
