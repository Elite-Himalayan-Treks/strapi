/**
 * inquiry controller: public create only (agent.md 1.3, security.md "Inquiry protection").
 * Order: honeypot → Turnstile (when configured) → validation → trip lookup → save whitelisted fields → email.
 * The client can never set internal fields (`inquiry_status`, `type`) or relations other than a published trip.
 */
import { factories } from '@strapi/strapi';
import { clientKey } from '../../../utils/rate-limiter';
import { isHoneypotFilled, validateInquiry } from '../services/validate';
import { isTurnstileEnabled, verifyTurnstile } from '../services/turnstile';
import { autoReplyCustomer, notifyCompany } from '../services/notify';

const UID = 'api::inquiry.inquiry';

export default factories.createCoreController(UID, ({ strapi }) => ({
  async create(ctx) {
    const raw = ctx.request.body;
    const body = (raw && typeof raw === 'object' && 'data' in raw ? (raw as { data: unknown }).data : raw) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return ctx.badRequest('Invalid request');
    }

    // Bots fill hidden fields. Answer like a success so they do not learn they were caught; nothing is saved.
    if (isHoneypotFilled(body)) {
      strapi.log.info('[inquiry] honeypot triggered; discarded');
      ctx.status = 201;
      ctx.body = { data: { ok: true } };
      return;
    }

    if (isTurnstileEnabled()) {
      const token = typeof body.turnstileToken === 'string' ? body.turnstileToken : undefined;
      const ip = clientKey(ctx.request.headers, ctx.request.ip);
      if (!(await verifyTurnstile(token, ip))) {
        ctx.status = 400;
        ctx.body = { data: null, error: { status: 400, name: 'ValidationError', message: 'Please complete the spam check and try again.' } };
        return;
      }
    }

    const result = validateInquiry(body);
    if (result.ok === false) {
      ctx.status = 400;
      ctx.body = {
        data: null,
        error: { status: 400, name: 'ValidationError', message: 'Please check the highlighted fields.', details: { errors: result.errors } },
      };
      return;
    }
    const input = result.value;

    let tripDocumentId: string | undefined;
    let tripTitle: string | undefined;
    if (input.tripDocumentId) {
      const trip = await strapi.documents('api::trip.trip').findOne({
        documentId: input.tripDocumentId,
        status: 'published',
        fields: ['title'],
      });
      if (trip) {
        tripDocumentId = trip.documentId;
        tripTitle = trip.title || undefined;
      }
    }

    try {
      await strapi.documents(UID).create({
        data: {
          name: input.name,
          email: input.email,
          phone: input.phone,
          country: input.country,
          message: input.message,
          trip_label: tripTitle || input.tripLabel,
          preferred_date: input.preferredDate,
          group_size: input.groupSize,
          source_page: input.sourcePage,
          type: 'website',
          inquiry_status: 'new',
          ...(tripDocumentId ? { trip: tripDocumentId } : {}),
        },
      });
    } catch (e) {
      strapi.log.error(`[inquiry] save failed: ${(e as Error).message}`);
      ctx.status = 500;
      ctx.body = { data: null, error: { status: 500, name: 'ApplicationError', message: 'We could not send your inquiry. Please try again or contact us directly.' } };
      return;
    }

    // Emails run after the response is decided; a mail outage never loses the inquiry (it is saved above).
    const emailing = Promise.allSettled([
      notifyCompany(input, strapi.log, tripTitle),
      autoReplyCustomer(input, strapi.log, tripTitle),
    ]);
    if (process.env.INQUIRY_EMAIL_AWAIT === 'true') await emailing;

    ctx.status = 201;
    ctx.body = { data: { ok: true } };
  },
}));
