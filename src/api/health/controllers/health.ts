import type { Core } from '@strapi/strapi';

const DB_TIMEOUT_MS = 3000;

export default ({ strapi }: { strapi: Core.Strapi }) => ({
  /** 200 `{status:"ok"}` when the database answers within 3 s, otherwise 503. No version or error details are exposed. */
  async check(ctx: any) {
    ctx.set('Cache-Control', 'no-store');
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        strapi.db.connection.raw('select 1'),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), DB_TIMEOUT_MS);
        }),
      ]);
      ctx.status = 200;
      ctx.body = { status: 'ok', database: 'ok' };
    } catch (err) {
      strapi.log.error(`[health] database check failed: ${(err as Error).message}`);
      ctx.status = 503;
      ctx.body = { status: 'error', database: 'unavailable' };
    } finally {
      clearTimeout(timer);
    }
  },
});
