/**
 * Server-side validation and sanitisation for public inquiries (agent.md 1.3, security.md "Inquiry protection").
 * Pure functions: no Strapi imports, so they are unit-tested directly.
 */

export type InquiryInput = {
  name: string;
  email: string;
  phone?: string;
  country?: string;
  message: string;
  tripDocumentId?: string;
  tripLabel?: string;
  preferredDate?: string;
  groupSize?: number;
  sourcePage?: string;
};

export type ValidationResult =
  | { ok: true; value: InquiryInput }
  | { ok: false; errors: Record<string, string> };

const EMAIL_RE = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]{2,}$/;
const PHONE_RE = /^[+0-9 ()./-]{5,40}$/;
const DOCUMENT_ID_RE = /^[a-z0-9]{10,64}$/;

/** Field names a bot fills in; a real visitor never sees them. Any value means spam. */
export const HONEYPOT_FIELDS = ['website', 'company_website', 'url'] as const;

/** Trim, drop control characters (keeps newlines and tabs) and collapse runs of blank lines. */
export function clean(value: unknown, maxLength: number): string {
  // Only strings and numbers are text. Objects/arrays ("[object Object]") count as missing.
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength + 1); // keep one extra char so "too long" is still detectable
}

export function isHoneypotFilled(body: Record<string, unknown>): boolean {
  return HONEYPOT_FIELDS.some((field) => {
    const v = body[field];
    return typeof v === 'string' ? v.trim() !== '' : v != null && v !== false;
  });
}

function isRealFutureOrTodayDate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value && value >= today;
}

export function validateInquiry(
  body: Record<string, unknown>,
  today = new Date().toISOString().slice(0, 10),
): ValidationResult {
  const errors: Record<string, string> = {};

  const name = clean(body.name, 120);
  const email = clean(body.email, 254).toLowerCase();
  const phone = clean(body.phone, 40);
  const country = clean(body.country, 80);
  const message = clean(body.message, 5000);
  const tripLabel = clean(body.trip_label ?? body.trip, 200);
  const tripDocumentId = clean(body.tripDocumentId ?? body.trip_document_id, 64);
  const preferredDate = clean(body.preferred_date ?? body.preferredDate, 10);
  const sourcePage = clean(body.source_page ?? body.sourcePage, 255);
  const groupRaw = body.group_size ?? body.groupSize;

  if (name.length < 2) errors.name = 'Please enter your name.';
  else if (name.length > 120) errors.name = 'Name is too long.';

  if (!email) errors.email = 'Please enter your email address.';
  else if (email.length > 254 || !EMAIL_RE.test(email)) errors.email = 'Please enter a valid email address.';

  if (phone && !PHONE_RE.test(phone)) errors.phone = 'Please enter a valid phone or WhatsApp number.';
  if (country.length > 80) errors.country = 'Country is too long.';

  if (message.length < 10) errors.message = 'Please tell us a little more (at least 10 characters).';
  else if (message.length > 5000) errors.message = 'Message is too long (5,000 characters max).';

  if (tripLabel.length > 200) errors.trip = 'Trip name is too long.';
  if (tripDocumentId && !DOCUMENT_ID_RE.test(tripDocumentId)) errors.trip = 'Unknown trip.';

  if (preferredDate && !isRealFutureOrTodayDate(preferredDate, today)) {
    errors.preferred_date = 'Please choose a valid date from today onwards.';
  }

  let groupSize: number | undefined;
  if (groupRaw !== undefined && groupRaw !== null && groupRaw !== '') {
    const n = Number(groupRaw);
    if (!Number.isInteger(n) || n < 1 || n > 100) errors.group_size = 'Group size must be between 1 and 100.';
    else groupSize = n;
  }

  if (sourcePage.length > 255) errors.source_page = 'Source page is too long.';

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      name,
      email,
      phone: phone || undefined,
      country: country || undefined,
      message,
      tripDocumentId: tripDocumentId || undefined,
      tripLabel: tripLabel || undefined,
      preferredDate: preferredDate || undefined,
      groupSize,
      sourcePage: sourcePage || undefined,
    },
  };
}

/** Escape text for safe inclusion in HTML email bodies. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
