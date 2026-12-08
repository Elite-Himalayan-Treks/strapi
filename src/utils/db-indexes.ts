/**
 * Database indexes Strapi's schema cannot declare (T-1.04 booking uniqueness, T-1.08 lookups).
 *
 * Applied at every start, after Strapi's schema sync. The migrations that first added them run before the
 * sync, so on a fresh database the tables did not exist yet and the indexes were skipped for good (T-1.13
 * finding). Strapi leaves extra indexes alone, and creation is skipped when the index already exists.
 */

export type IndexSpec = { name: string; table: string; column: string; unique?: boolean };

export const INDEXES: readonly IndexSpec[] = [
  // Booking has draft & publish off, so each booking is one row: real uniqueness for concurrent checkouts.
  { name: 'bookings_idempotency_key_uq', table: 'bookings', column: 'idempotency_key', unique: true },
  { name: 'bookings_invoice_no_uq', table: 'bookings', column: 'invoice_no', unique: true },
  ...(
    [
      ['trips', 'slug'],
      ['trips', 'featured'],
      ['trips', 'service_type'],
      ['blogs', 'slug'],
      ['blog_categories', 'slug'],
      ['regions', 'slug'],
      ['destinations', 'slug'],
      ['activities', 'slug'],
      ['static_pages', 'slug'],
    ] as const
  ).map(([table, column]) => ({ name: `${table}_${column}_idx`, table, column })),
];

export function createIndexSql(spec: IndexSpec): string {
  return spec.unique
    ? `CREATE UNIQUE INDEX IF NOT EXISTS ${spec.name} ON ${spec.table} (${spec.column}) WHERE ${spec.column} IS NOT NULL`
    : `CREATE INDEX IF NOT EXISTS ${spec.name} ON ${spec.table} (${spec.column})`;
}

/** Indexes still to create: the column exists (so the table does) and no index of that name exists yet. */
export function missingIndexes(
  existingIndexNames: ReadonlySet<string>,
  existingColumns: ReadonlySet<string>,
): IndexSpec[] {
  return INDEXES.filter(
    (spec) => !existingIndexNames.has(spec.name) && existingColumns.has(`${spec.table}.${spec.column}`),
  );
}
