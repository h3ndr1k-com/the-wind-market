// src/lib/email.ts
// SERVER-ONLY: Minimal Resend wrapper. We use fetch directly — the REST API
// is simple enough that pulling in the SDK just for this is net-negative.
//
// Docs: https://resend.com/docs/api-reference/emails/send-email

import { formatWindScoreDisplay } from "@/lib/format-wind-score";
import { firstName, requesterLabel } from "@/lib/requester-display-name";

export { firstName, requesterLabel } from "@/lib/requester-display-name";

const RESEND_URL = "https://api.resend.com/emails";

// Same verified-domain sender as Supabase Auth SMTP. Resend's onboarding@resend.dev
// test domain returns HTTP 200 but only delivers to the account owner — never
// to a second kiter inbox. Override with RESEND_FROM after verifying DNS.
export const VERIFIED_DEFAULT_FROM = "The Wind Market <noreply@thewindmarket.com>";
export const RESEND_FROM_TEST_DOMAIN_ERROR = "RESEND_FROM_TEST_DOMAIN";

export function resolveEmailFrom(): string {
  const configured = process.env.RESEND_FROM?.trim();
  return configured || VERIFIED_DEFAULT_FROM;
}

export function isResendTestFrom(from: string): boolean {
  return /@resend\.dev\b/i.test(from) || /resend\.dev>/i.test(from);
}

export function emailHostFromAddress(from: string): string {
  const match = from.match(/@([^>\s]+)/);
  return (match?.[1] ?? "").toLowerCase();
}

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SendEmailResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export async function sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    // Graceful no-op: alerts still get saved to DB, they just don't deliver
    // email until the key is configured. Easier than throwing on every cron run.
    console.warn("RESEND_API_KEY not set — email not sent");
    return { ok: false, error: "RESEND_API_KEY missing" };
  }

  const from = resolveEmailFrom();
  const fromHost = emailHostFromAddress(from);
  const isProd =
    process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
  if (isProd && isResendTestFrom(from)) {
    console.error(
      "RESEND_FROM uses resend.dev test domain — refusing send. External recipients will not receive email. Set RESEND_FROM to a verified domain on Vercel (e.g. The Wind Market <noreply@thewindmarket.com>).",
      { fromHost },
    );
    return { ok: false, error: RESEND_FROM_TEST_DOMAIN_ERROR };
  }

  const res = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      text: params.text,
    }),
  });

  if (!res.ok) {
    const error = await res.text();
    console.error("Resend send failed:", res.status, error, { fromHost });
    return { ok: false, error: `HTTP ${res.status}: ${error}` };
  }

  const data = (await res.json()) as { id?: string };
  console.info("sendEmail:", { ok: true, fromHost, resendId: data.id });
  return { ok: true, id: data.id };
}

// --- Alert email template ----------------------------------------------------

export interface AlertFiredEmailParams {
  spotName: string;
  spotCountry: string;
  origin: string;
  destination: string;
  priceUsd: number | null;
  priceThresholdUsd: number | null;
  windValueStars: number | null;
  minWindValueStars: number | null;
  spotUrl: string;
  bookUrl: string;
}

export function renderAlertEmail(p: AlertFiredEmailParams): { subject: string; html: string; text: string } {
  const priceHit = p.priceThresholdUsd != null && p.priceUsd != null && p.priceUsd <= p.priceThresholdUsd;
  const windHit = p.minWindValueStars != null && p.windValueStars != null && p.windValueStars >= p.minWindValueStars;

  const headline =
    priceHit && windHit
      ? `${p.spotName}: price dropped AND wind is firing`
      : priceHit
        ? `${p.spotName}: flight dropped to $${Math.round(p.priceUsd!)}`
        : `${p.spotName}: wind hit ${formatWindScoreDisplay(p.windValueStars ?? 0)}★`;

  const subject = `🪁 ${headline}`;

  const priceLine = priceHit
    ? `<p style="margin:0 0 8px;"><strong>Flight:</strong> $${Math.round(
        p.priceUsd!
      )} (your target: $${p.priceThresholdUsd})</p>`
    : p.priceUsd != null
      ? `<p style="margin:0 0 8px;color:#666;"><strong>Flight:</strong> $${Math.round(
          p.priceUsd
        )}</p>`
      : "";

  const windLine = windHit
    ? `<p style="margin:0 0 8px;"><strong>Wind Value:</strong> ${formatWindScoreDisplay(
        p.windValueStars ?? 0,
      )}★ (your target: ${p.minWindValueStars}★)</p>`
    : p.windValueStars != null
      ? `<p style="margin:0 0 8px;color:#666;"><strong>Wind Value:</strong> ${formatWindScoreDisplay(
          p.windValueStars,
        )}★</p>`
      : "";

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;margin:0 auto;padding:24px;">
      <h1 style="font-size:22px;margin:0 0 16px;">${headline}</h1>
      <p style="color:#555;margin:0 0 16px;">
        ${p.origin} → ${p.destination} · ${p.spotCountry}
      </p>
      ${priceLine}
      ${windLine}
      <div style="margin:24px 0;">
        <a href="${p.bookUrl}" style="display:inline-block;background:#0071e3;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">
          Book flight
        </a>
        <a href="${p.spotUrl}" style="display:inline-block;margin-left:8px;color:#0071e3;padding:12px 24px;text-decoration:none;">
          View spot
        </a>
      </div>
      <p style="color:#999;font-size:12px;margin-top:32px;">
        Snoozed for 3 days so we don't re-ping you. Manage or cancel alerts at <a href="${p.spotUrl.split("/spots/")[0]}/alerts">/alerts</a>.
      </p>
    </div>
  `;

  const text = [
    headline,
    `${p.origin} → ${p.destination} · ${p.spotCountry}`,
    priceHit && p.priceUsd != null
      ? `Flight: $${Math.round(p.priceUsd)} (target: $${p.priceThresholdUsd})`
      : "",
    windHit && p.windValueStars != null
      ? `Wind Value: ${formatWindScoreDisplay(p.windValueStars)}★ (target: ${p.minWindValueStars}★)`
      : "",
    `Book: ${p.bookUrl}`,
    `Spot: ${p.spotUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return { subject, html, text };
}

// --- Message-request email ---------------------------------------------------

export interface MessageRequestEmailParams {
  requesterName: string;
  recipientName?: string;
  acceptUrl: string;
  logoUrl?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderMessageRequestEmail(
  p: MessageRequestEmailParams,
): { subject: string; html: string; text: string } {
  const recipientFirst = firstName(p.recipientName ?? "");
  const requesterFirst = requesterLabel(p.requesterName);
  const safeRequester = escapeHtml(requesterFirst);
  const greeting = recipientFirst ? `Hey ${escapeHtml(recipientFirst)},` : "Hey,";
  const href = escapeHtml(p.acceptUrl);
  const logoUrl = p.logoUrl ? escapeHtml(p.logoUrl) : "";
  const subject = `${requesterFirst} wants to chat on The Wind Market`;

  const logoRow = logoUrl
    ? `<img src="${logoUrl}" alt="The Wind Market" width="180" style="display:block;border:0;height:auto;margin:0 0 20px;" />`
    : `<p style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#2997ff;margin:0 0 20px;font-weight:bold;">The Wind Market</p>`;

  const html = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#ffffff;">
      <tr>
        <td bgcolor="#ffffff" style="background-color:#ffffff;padding:32px 24px;font-family:Arial,Helvetica,sans-serif;">
          ${logoRow}
          <p style="font-size:16px;color:#1d1d1f;margin:0 0 8px;">${greeting}</p>
          <h1 style="font-size:22px;color:#1d1d1f;margin:0 0 12px;">${safeRequester} wants to chat</h1>
          <p style="color:#3c4043;margin:0 0 24px;font-size:16px;line-height:1.5;">
            ${safeRequester} sent you a message request. Sign in to accept and start chatting.
          </p>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td bgcolor="#2997ff" style="background-color:#2997ff;border-radius:999px;">
                <a href="${href}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.2;font-weight:bold;color:#ffffff;text-decoration:none;background-color:#2997ff;border-radius:999px;">
                  Accept chat
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  `;

  const text = [
    greeting.replace(/,$/, ""),
    "",
    `${requesterFirst} wants to chat`,
    `${requesterFirst} sent you a message request. Sign in to accept and start chatting.`,
    "",
    `Accept chat: ${p.acceptUrl}`,
  ].join("\n");

  return { subject, html, text };
}
