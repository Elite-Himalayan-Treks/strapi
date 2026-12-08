'use strict';

// Superseded for fresh databases: these indexes are now also ensured at every start by src/utils/db-indexes.ts
// (on a new database this migration runs before the tables exist and skips). Kept as history.

/**
 * T-1.08: indexes for the lookups the frontend makes on every page: by slug (detail pages and
 * filters) and the trip listing filters. Strapi's schema does not declare these, and its schema
 * sync leaves extra indexes alone. Skips tables or columns that do not exist yet (fresh database).
 */
const INDEXES = [
  ['trips', 'slug'],
  ['trips', 'featured'],
  ['trips', 'service_type'],
  ['blogs', 'slug'],
  ['blog_categories', 'slug'],
  ['regions', 'slug'],
  ['destinations', 'slug'],
  ['activities', 'slug'],
  ['static_pages', 'slug'],
];

module.exports = {
  async up(knex) {
    for (const [table, column] of INDEXES) {
      if (!(await knex.schema.hasTable(table)) || !(await knex.schema.hasColumn(table, column))) continue;
      await knex.raw(`CREATE INDEX IF NOT EXISTS ${table}_${column}_idx ON ${table} (${column})`);
    }
  },
};
