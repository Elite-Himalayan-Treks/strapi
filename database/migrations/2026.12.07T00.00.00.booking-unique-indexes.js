'use strict';

// Superseded for fresh databases: these indexes are now also ensured at every start by src/utils/db-indexes.ts
// (on a new database this migration runs before the tables exist and skips). Kept as history.

/**
 * Real database unique indexes for bookings (T-1.04 review finding).
 * Strapi's `"unique": true` in schema.json is only an application-level check, so two concurrent
 * checkouts with the same idempotency key could both insert. These partial indexes make the
 * database the final judge. Safe on a fresh database (skips if the table/columns do not exist yet).
 */
module.exports = {
  async up(knex) {
    if (!(await knex.schema.hasTable('bookings'))) return;
    if (await knex.schema.hasColumn('bookings', 'idempotency_key')) {
      await knex.raw(
        'CREATE UNIQUE INDEX IF NOT EXISTS bookings_idempotency_key_uq ON bookings (idempotency_key) WHERE idempotency_key IS NOT NULL',
      );
    }
    if (await knex.schema.hasColumn('bookings', 'invoice_no')) {
      // Booking has draft & publish off, so each booking is exactly one row.
      await knex.raw(
        'CREATE UNIQUE INDEX IF NOT EXISTS bookings_invoice_no_uq ON bookings (invoice_no) WHERE invoice_no IS NOT NULL',
      );
    }
  },
};
