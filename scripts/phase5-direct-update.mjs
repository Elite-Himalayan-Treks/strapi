/**
 * Phase 5 direct-pg update (T-5.04 fast path).
 *
 * Bypasses Strapi startup. Reads DATABASE_URL from .env.local, connects
 * directly to PostgreSQL, and updates only the Phase 5 enriched fields.
 *
 * Fields updated per trip:
 *   fitness_level, accommodation, meals, transportation (simple columns)
 *   overview, short_description (if changed)
 *   max_altitude_m, duration_days (if set)
 *   qa_blocks (component — delete old + insert new)
 *
 * Usage:
 *   node --env-file-if-exists=.env.local scripts/phase5-direct-update.mjs [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRY = process.argv.includes('--dry-run');

// ---------------------------------------------------------------------------
// Connect
// ---------------------------------------------------------------------------
const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) { console.error('DATABASE_URL not set'); process.exit(1); }

// Strip sslmode from URL (same as config/database.ts) and add ssl options
const url = new URL(dbUrl);
url.searchParams.delete('sslmode');

const client = new pg.Client({
  connectionString: url.toString(),
  ssl: { rejectUnauthorized: false },
});

await client.connect();
console.log('Connected to database.');

// ---------------------------------------------------------------------------
// Discover table names (Strapi 5 naming)
// ---------------------------------------------------------------------------
const { rows: tables } = await client.query(`
  SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
`);
const tableNames = new Set(tables.map(r => r.tablename));

// Trips table: Strapi 5 uses pluralised collection name
const TRIPS_TABLE = tableNames.has('trips') ? 'trips' : null;
if (!TRIPS_TABLE) { console.error('trips table not found'); await client.end(); process.exit(1); }

// Component table for qa_blocks
const QA_TABLE = tableNames.has('components_trip_qa_blocks') ? 'components_trip_qa_blocks' : null;

// Join table for components (entity ↔ component)
// Strapi 5: {entity}_cmps
const JOIN_TABLE = ['trips_cmps', 'trips_components_links', 'trips_components']
  .find(t => tableNames.has(t)) || null;

console.log(`Tables: trips=${TRIPS_TABLE}, qa=${QA_TABLE}, join=${JOIN_TABLE}`);

// Check the columns on the join table
let joinCols = [];
if (JOIN_TABLE) {
  const { rows: cols } = await client.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = $1 AND table_schema = 'public'
  `, [JOIN_TABLE]);
  joinCols = cols.map(r => r.column_name);
  console.log('Join table columns:', joinCols.join(', '));
}

// Check trips table columns
const { rows: tripCols } = await client.query(`
  SELECT column_name FROM information_schema.columns
  WHERE table_name = 'trips' AND table_schema = 'public'
`);
const tripColSet = new Set(tripCols.map(r => r.column_name));
console.log('Trips table has', tripCols.length, 'columns');

// ---------------------------------------------------------------------------
// Load fixture
// ---------------------------------------------------------------------------
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed/fixture.json'), 'utf8'));
const trips = fixture.collections['api::trip.trip'] || [];
console.log(`Fixture has ${trips.length} trips\n`);

// ---------------------------------------------------------------------------
// Simple column fields to update (must exist on trips table)
// ---------------------------------------------------------------------------
const SIMPLE_FIELDS = [
  'fitness_level', 'accommodation', 'meals', 'transportation',
  'overview', 'short_description', 'max_altitude', 'max_altitude_m',
  'duration_days', 'duration_night', 'start_point', 'end_point',
  'highlights', 'insurance_note', 'altitude_safety', 'visa_info',
  'permits', 'best_season', 'trip_code',
].filter(f => tripColSet.has(f));

console.log('Will update fields:', SIMPLE_FIELDS.join(', '), '\n');

// ---------------------------------------------------------------------------
// Process each trip
// ---------------------------------------------------------------------------
let updated = 0, skipped = 0, qaInserted = 0;

for (const trip of trips) {
  // Find the trip's document
  const { rows } = await client.query(
    `SELECT id, document_id FROM ${TRIPS_TABLE} WHERE slug = $1 AND published_at IS NOT NULL LIMIT 1`,
    [trip.slug]
  );
  const draft = await client.query(
    `SELECT id, document_id FROM ${TRIPS_TABLE} WHERE slug = $1 AND published_at IS NULL LIMIT 1`,
    [trip.slug]
  );

  const records = [...rows, ...draft.rows];
  if (records.length === 0) {
    console.log(`  SKIP ${trip.slug} — not in DB yet`);
    skipped++;
    continue;
  }

  // Build SET clause for simple fields
  const sets = [];
  const vals = [];
  let idx = 1;
  for (const field of SIMPLE_FIELDS) {
    if (trip[field] !== undefined) {
      sets.push(`${field} = $${idx++}`);
      vals.push(trip[field]);
    }
  }

  if (sets.length === 0 && !QA_TABLE) {
    skipped++;
    continue;
  }

  if (!DRY && sets.length > 0) {
    // Update all versions (draft + published) for this slug
    for (const rec of records) {
      await client.query(
        `UPDATE ${TRIPS_TABLE} SET ${sets.join(', ')} WHERE id = $${idx}`,
        [...vals, rec.id]
      );
    }
  }

  // Handle qa_blocks
  if (QA_TABLE && JOIN_TABLE && trip.qa_blocks?.length > 0) {
    // Use first record's document_id
    const docId = records[0].document_id;
    const entityIds = records.map(r => r.id);

    if (!DRY) {
      // Delete existing qa_blocks for this trip's entity rows
      // First find existing component ids to delete from components table
      let existingQaIds = [];
      if (joinCols.includes('entity_id') && joinCols.includes('cmp_id')) {
        const { rows: existing } = await client.query(
          `SELECT cmp_id FROM ${JOIN_TABLE}
           WHERE entity_id = ANY($1::int[])
             AND component_type = 'trip.qa-block'`,
          [entityIds]
        );
        existingQaIds = existing.map(r => r.cmp_id);
        await client.query(
          `DELETE FROM ${JOIN_TABLE} WHERE entity_id = ANY($1::int[]) AND component_type = 'trip.qa-block'`,
          [entityIds]
        );
      } else if (joinCols.includes('trip_id') && joinCols.includes('cmp_id')) {
        const { rows: existing } = await client.query(
          `SELECT cmp_id FROM ${JOIN_TABLE}
           WHERE trip_id = ANY($1::int[])
             AND component_type = 'trip.qa-block'`,
          [entityIds]
        );
        existingQaIds = existing.map(r => r.cmp_id);
        await client.query(
          `DELETE FROM ${JOIN_TABLE} WHERE trip_id = ANY($1::int[]) AND component_type = 'trip.qa-block'`,
          [entityIds]
        );
      }
      // Delete old component rows
      if (existingQaIds.length > 0) {
        await client.query(`DELETE FROM ${QA_TABLE} WHERE id = ANY($1::int[])`, [existingQaIds]);
      }

      // Insert new qa_blocks for each entity row (draft + published)
      for (const entityId of entityIds) {
        for (let i = 0; i < trip.qa_blocks.length; i++) {
          const qa = trip.qa_blocks[i];
          // Insert component row
          const { rows: [inserted] } = await client.query(
            `INSERT INTO ${QA_TABLE} (question, answer, display_order, icon, include_in_faq_schema)
             VALUES ($1, $2, $3, $4, $5) RETURNING id`,
            [
              qa.question,
              qa.answer,
              qa.display_order ?? (i + 1),
              qa.icon ?? null,
              qa.include_in_faq_schema ?? false,
            ]
          );

          // Insert join row
          if (joinCols.includes('entity_id')) {
            await client.query(
              `INSERT INTO ${JOIN_TABLE} (entity_id, cmp_id, component_type, field, "order")
               VALUES ($1, $2, $3, $4, $5)`,
              [entityId, inserted.id, 'trip.qa-block', 'qa_blocks', i + 1]
            );
          } else if (joinCols.includes('trip_id')) {
            await client.query(
              `INSERT INTO ${JOIN_TABLE} (trip_id, cmp_id, component_type, field, "order")
               VALUES ($1, $2, $3, $4, $5)`,
              [entityId, inserted.id, 'trip.qa-block', 'qa_blocks', i + 1]
            );
          }
          qaInserted++;
        }
      }
    }
  }

  updated++;
  if (sets.length > 0 || (QA_TABLE && trip.qa_blocks?.length)) {
    const qaCount = trip.qa_blocks?.length ?? 0;
    console.log(`  ✓ ${trip.slug} — ${sets.length} fields${qaCount ? ` + ${qaCount} qa_blocks` : ''}`);
  }
}

await client.end();

console.log(`\nDone. Updated: ${updated}, Skipped: ${skipped}, QA blocks inserted: ${qaInserted}`);
if (DRY) console.log('(dry run — nothing written)');
