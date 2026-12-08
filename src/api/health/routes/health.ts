/**
 * Readiness check for uptime monitors and container orchestration (T-1.14).
 * `GET /_health` (built into Strapi) only says the HTTP server is up; this also checks the database.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/health',
      handler: 'health.check',
      config: {
        auth: false,
        middlewares: [{ name: 'global::rate-limit', config: { bucket: 'health', max: 120, windowMs: 60000 } }],
      },
    },
  ],
};
