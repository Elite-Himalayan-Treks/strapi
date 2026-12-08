import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INDEXES, missingIndexes, createIndexSql } from './db-indexes.ts';

const allColumns = new Set(INDEXES.map((s) => `${s.table}.${s.column}`));

test('fresh database after schema sync: every index is missing', () => {
  assert.equal(missingIndexes(new Set(), allColumns).length, INDEXES.length);
});

test('existing indexes are not recreated', () => {
  const names = new Set(INDEXES.map((s) => s.name));
  assert.deepEqual(missingIndexes(names, allColumns), []);
});

test('indexes on tables or columns that do not exist are skipped', () => {
  const columns = new Set([...allColumns].filter((c) => !c.startsWith('bookings.')));
  const missing = missingIndexes(new Set(), columns);
  assert.ok(missing.every((s) => s.table !== 'bookings'));
  assert.equal(missing.length, INDEXES.length - 2);
});

test('booking indexes are partial unique indexes; lookups are plain', () => {
  const sql = INDEXES.map(createIndexSql);
  assert.match(sql[0], /^CREATE UNIQUE INDEX IF NOT EXISTS bookings_idempotency_key_uq .* WHERE idempotency_key IS NOT NULL$/);
  assert.equal(createIndexSql({ name: 'trips_slug_idx', table: 'trips', column: 'slug' }), 'CREATE INDEX IF NOT EXISTS trips_slug_idx ON trips (slug)');
});
