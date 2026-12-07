'use strict';

/**
 * Inquiry status values follow agent.md 1.3: new | contacted | closed (T-1.10).
 * The old value `in_progress` becomes `contacted`. Strapi stores enumerations as strings, so only data changes.
 */
module.exports = {
  async up(knex) {
    if (!(await knex.schema.hasTable('inquiries'))) return;
    if (!(await knex.schema.hasColumn('inquiries', 'inquiry_status'))) return;
    await knex('inquiries').where({ inquiry_status: 'in_progress' }).update({ inquiry_status: 'contacted' });
  },
};
