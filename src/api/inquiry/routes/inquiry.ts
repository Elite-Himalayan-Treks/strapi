/**
 * inquiry router: only the public `create` route exists. There is no public or authenticated find/findOne/update/delete;
 * the team reads inquiries in the admin panel (Content Manager).
 */
import { factories } from '@strapi/strapi';

export default factories.createCoreRouter('api::inquiry.inquiry', {
  only: ['create'],
  config: {
    create: {
      middlewares: [
        {
          name: 'global::rate-limit',
          config: {
            bucket: 'inquiry',
            max: Number(process.env.INQUIRY_RATE_LIMIT_MAX) || 5,
            windowMs: 10 * 60_000,
          },
        },
      ],
    },
  },
});
