/**
 * Inquiry emails through Resend's HTTP API (no SDK dependency).
 * - Company notification to INQUIRY_NOTIFY_EMAIL (reply-to = the customer, so a reply goes straight to them).
 * - Optional auto-reply to the customer when INQUIRY_AUTOREPLY=true (needs a sender on a verified domain).
 * Failures are logged and never fail the inquiry itself: the inquiry is already saved in Strapi.
 */
import { escapeHtml, type InquiryInput } from './validate';
import { isTurnstileEnabled } from './turnstile';

type Logger = { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void };

const DEFAULT_FROM = 'Elite Himalayan Treks <onboarding@resend.dev>';

async function sendEmail(
  payload: { to: string[]; subject: string; html: string; text: string; reply_to?: string },
  log: Logger,
): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    log.warn('[inquiry] RESEND_API_KEY not set; email skipped');
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM || DEFAULT_FROM, ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      // Resend error bodies describe the problem (e.g. unverified sender) without echoing secrets.
      const body = (await res.text()).slice(0, 300);
      log.error(`[inquiry] Resend HTTP ${res.status}: ${body}`);
      return false;
    }
    const sent = (await res.json().catch(() => ({}))) as { id?: string };
    log.info(`[inquiry] email accepted by Resend (id ${sent.id ?? 'n/a'}, ${payload.to.length} recipient(s))`);
    return true;
  } catch (e) {
    log.error(`[inquiry] Resend request failed: ${(e as Error).message}`);
    return false;
  }
}

function rows(input: InquiryInput, tripTitle?: string): Array<[string, string]> {
  return [
    ['Name', input.name],
    ['Email', input.email],
    ['Phone / WhatsApp', input.phone || '–'],
    ['Country', input.country || '–'],
    ['Trip', tripTitle || input.tripLabel || 'General inquiry'],
    ['Preferred date', input.preferredDate || '–'],
    ['Group size', input.groupSize ? String(input.groupSize) : '–'],
    ['Sent from', input.sourcePage || '–'],
  ];
}

export async function notifyCompany(input: InquiryInput, log: Logger, tripTitle?: string): Promise<boolean> {
  const to = process.env.INQUIRY_NOTIFY_EMAIL;
  if (!to) {
    log.warn('[inquiry] INQUIRY_NOTIFY_EMAIL not set; company notification skipped');
    return false;
  }
  const subjectTrip = (tripTitle || input.tripLabel || 'General inquiry').replace(/[\r\n]+/g, ' ').slice(0, 80);
  const subjectName = input.name.replace(/[\r\n]+/g, ' ').slice(0, 60);
  const table = rows(input, tripTitle)
    .map(([k, v]) => `<tr><th align="left" style="padding:4px 12px 4px 0">${escapeHtml(k)}</th><td style="padding:4px 0">${escapeHtml(v)}</td></tr>`)
    .join('');
  const html = `<h2 style="margin:0 0 12px">New inquiry</h2><table>${table}</table>
<h3 style="margin:16px 0 8px">Message</h3><p style="white-space:pre-wrap">${escapeHtml(input.message)}</p>
<p style="color:#555;font-size:13px">Reply to this email to answer the customer directly. The inquiry is also saved in the CMS (Inquiry).</p>`;
  const text = `New inquiry\n\n${rows(input, tripTitle).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nMessage:\n${input.message}\n`;
  return sendEmail(
    { to: to.split(',').map((s) => s.trim()).filter(Boolean), subject: `New inquiry: ${subjectTrip} – ${subjectName}`, html, text, reply_to: input.email },
    log,
  );
}

/**
 * Optional "we received your inquiry" email. The recipient address is not verified, so the message contains
 * no visitor-supplied text (no name, no free-text trip), only a trip title we resolved from a published trip.
 * It runs only while Turnstile is on, so a script cannot use it to send mail to arbitrary addresses.
 */
export async function autoReplyCustomer(input: InquiryInput, log: Logger, tripTitle?: string): Promise<boolean> {
  if (process.env.INQUIRY_AUTOREPLY !== 'true') return false;
  if (!isTurnstileEnabled()) {
    log.warn('[inquiry] INQUIRY_AUTOREPLY is on but Turnstile is off; auto-reply skipped');
    return false;
  }
  const about = tripTitle ? ` about ${tripTitle}` : '';
  const text = `Hello,\n\nThanks for getting in touch${about}. We have your message and will reply as soon as we can.\n\nElite Himalayan Treks`;
  const html = `<p>Hello,</p><p>Thanks for getting in touch${tripTitle ? ` about <strong>${escapeHtml(tripTitle)}</strong>` : ''}. We have your message and will reply as soon as we can.</p><p>Elite Himalayan Treks</p>`;
  const replyTo = (process.env.INQUIRY_NOTIFY_EMAIL || '').split(',')[0]?.trim() || undefined;
  return sendEmail({ to: [input.email], subject: 'We received your inquiry', html, text, reply_to: replyTo }, log);
}
