/**
 * Booking feature gate (agent.md 1.4).
 *
 * While BOOKING_ENABLED is not "true", every public booking and payment API route
 * (`/api/bookings*`, `/api/payments*`) answers 404 as if it did not exist.
 * The router matches case-insensitively, so paths are compared lower-cased. The route policy
 * `global::booking-enabled` is the second layer. The code stays in the repo; admin access through the Content Manager is unaffected.
 */
import type { Core } from '@strapi/strapi';

export const isBookingEnabled = () => process.env.BOOKING_ENABLED === 'true';

export default (_config: unknown, { strapi }: { strapi: Core.Strapi }) => {
  const prefix = (strapi.config.get('api.rest.prefix', '/api') as string).replace(/\/$/, '').toLowerCase();
  const gatedPrefixes = [`${prefix}/bookings`, `${prefix}/payments`];
  const isGated = (path: string) =>
    gatedPrefixes.some((p) => path === p || path.startsWith(`${p}/`));

  return async (ctx: any, next: () => Promise<void>) => {
    if (!isBookingEnabled() && isGated(String(ctx.path).toLowerCase())) {
      ctx.status = 404;
      ctx.body = { data: null, error: { status: 404, name: 'NotFoundError', message: 'Not Found' } };
      return;
    }
    await next();
  };
};
