/**
 * Route middleware: per-client rate limit (security.md "rate limiting per IP"; BUG-024).
 * Usage in a route: middlewares: [{ name: 'global::rate-limit', config: { bucket: 'inquiry', max: 5, windowMs: 600000 } }]
 */
import type { Core } from '@strapi/strapi';
import { FixedWindowLimiter, clientKey } from '../utils/rate-limiter';

const limiter = new FixedWindowLimiter();

type Config = { bucket?: string; max?: number; windowMs?: number };

export default (config: Config, _ctx: { strapi: Core.Strapi }) => {
  const bucket = config?.bucket || 'default';
  const max = Number(config?.max) || 30;
  const windowMs = Number(config?.windowMs) || 10 * 60_000;

  return async (ctx: any, next: () => Promise<void>) => {
    if (process.env.RATE_LIMIT_DISABLED === 'true' && process.env.NODE_ENV !== 'production') return next();
    const key = `${bucket}:${clientKey(ctx.request.headers, ctx.request.ip)}`;
    const result = limiter.hit(key, max, windowMs);
    ctx.set('RateLimit-Limit', String(max));
    ctx.set('RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      ctx.set('Retry-After', String(result.retryAfterSec));
      ctx.status = 429;
      ctx.body = {
        data: null,
        error: { status: 429, name: 'TooManyRequestsError', message: 'Too many requests. Please try again a little later.' },
      };
      return;
    }
    await next();
  };
};
