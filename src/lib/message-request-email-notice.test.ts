import { describe, expect, it } from "vitest";
import { messageRequestEmailNotice } from "./message-request-email-notice";

describe("messageRequestEmailNotice", () => {
  it("confirms when a create or pending-retry email was sent", () => {
    expect(messageRequestEmailNotice({ emailSent: true })).toMatch(/Email sent/i);
  });

  it("explains the one-minute cooldown on pending retry", () => {
    expect(
      messageRequestEmailNotice({ emailSent: false, emailError: "notify_rate_limited" }),
    ).toMatch(/minute/i);
  });

  it("covers missing recipient email and Resend test-domain failures", () => {
    expect(
      messageRequestEmailNotice({
        emailSent: false,
        emailError: "recipient_email_missing",
      }),
    ).toMatch(/couldn't find their email/i);
    expect(
      messageRequestEmailNotice({
        emailSent: false,
        emailError: "RESEND_FROM_TEST_DOMAIN",
      }),
    ).toMatch(/test sender/i);
  });

  it("returns null when the API omitted email fields", () => {
    expect(messageRequestEmailNotice({})).toBeNull();
  });
});
