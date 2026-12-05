// Copy all Strapi data from a SQLite file into an already-initialised (by Strapi) PostgreSQL schema.
// Usage: node migrate-sqlite-to-pg.mjs <sqlite.db> <backend .env file> [--verify-only]
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { Client, types: pgTypes } = require('pg');
pgTypes.setTypeParser(1082, (v) => v); // date as raw YYYY-MM-DD
const canon = (x) => Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x;

const [sqlitePath, envPath, flag] = process.argv.slice(2);
const verifyOnly = flag === '--verify-only';
const env = Object.fromEntries(fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
  .filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l))
  .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
const url = new URL(env.DATABASE_URL); url.searchParams.delete('sslmode');
const pg = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: false } });
const lite = new DatabaseSync(sqlitePath, { readOnly: true });

const SKIP = new Set(['strapi_database_schema', 'strapi_migrations', 'strapi_migrations_internal']);
const q = (s) => '"' + s.replace(/"/g, '""') + '"';

function toPg(v, type) {
  if (v === null || v === undefined) return null;
  switch (type) {
    case 'boolean': return typeof v === 'string' ? v === 'true' || v === '1' : Boolean(Number(v));
    case 'timestamp with time zone':
    case 'timestamp without time zone': {
      const d = typeof v === 'number' ? new Date(v) : new Date(String(v).includes('T') || /^\d{4}-/.test(v) ? v : Number(v));
      return isNaN(d.getTime()) ? v : d;
    }
    case 'date': return typeof v === 'number' ? new Date(v).toISOString().slice(0, 10) : v;
    case 'json': case 'jsonb': return typeof v === 'string' ? v : JSON.stringify(v);
    default: return typeof v === 'bigint' ? v.toString() : v;
  }
}
// Normalise a value from either side for comparison
function norm(v, type) {
  if (v === null || v === undefined) return null;
  if (type === 'boolean') return typeof v === 'boolean' ? v : toPg(v, 'boolean');
  if (type.startsWith('timestamp')) { const d = v instanceof Date ? v : toPg(v, type); return d instanceof Date ? d.getTime() : String(d); }
  if (type === 'date') { if (v instanceof Date) return v.toISOString().slice(0, 10); return String(toPg(v, 'date')).slice(0, 10); }
  if (type === 'json' || type === 'jsonb') { try { return JSON.stringify(canon(typeof v === 'string' ? JSON.parse(v) : v)); } catch { return String(v); } }
  if (['integer', 'bigint', 'numeric', 'double precision', 'real', 'smallint'].includes(type)) return Number(v);
  return String(v);
}

await pg.connect();
const liteTables = lite.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%'").all().map((r) => r.name).filter((t) => !SKIP.has(t));
const colRows = (await pg.query("select table_name, column_name, data_type, is_nullable from information_schema.columns where table_schema='public'")).rows;
const pgCols = {};
for (const r of colRows) (pgCols[r.table_name] ??= {})[r.column_name] = r;

const report = { tables: [], onlyInSqlite: [], onlyInPg: [], droppedColumns: [], fkIssues: [], mismatches: [] };
report.onlyInPg = Object.keys(pgCols).filter((t) => !liteTables.includes(t) && !SKIP.has(t));
const common = liteTables.filter((t) => { if (!pgCols[t]) { report.onlyInSqlite.push(t); return false; } return true; });

if (!verifyOnly) {
  await pg.query('BEGIN');
  try {
    const fks = (await pg.query(`select conrelid::regclass::text tbl, conname, pg_get_constraintdef(oid) def from pg_constraint where contype='f' and connamespace='public'::regnamespace`)).rows;
    for (const fk of fks) await pg.query(`alter table ${fk.tbl} drop constraint ${q(fk.conname)}`);
    for (const t of common) {
      const liteCols = lite.prepare(`pragma table_info(${q(t)})`).all().map((c) => c.name);
      const cols = liteCols.filter((c) => pgCols[t][c]);
      liteCols.filter((c) => !pgCols[t][c]).forEach((c) => report.droppedColumns.push(`${t}.${c}`));
      await pg.query(`truncate table ${q(t)} restart identity cascade`);
      const rows = lite.prepare(`select * from ${q(t)}`).all();
      const batch = 200;
      for (let i = 0; i < rows.length; i += batch) {
        const slice = rows.slice(i, i + batch);
        const params = []; const tuples = [];
        for (const row of slice) {
          tuples.push('(' + cols.map((c) => { params.push(toPg(row[c], pgCols[t][c].data_type)); return '$' + params.length; }).join(',') + ')');
        }
        await pg.query(`insert into ${q(t)} (${cols.map(q).join(',')}) values ${tuples.join(',')}`, params);
      }
      if (pgCols[t].id) await pg.query(`select setval(pg_get_serial_sequence($1,'id'), coalesce((select max(id) from ${q(t)}),1), (select max(id) from ${q(t)}) is not null) where pg_get_serial_sequence($1,'id') is not null`, [t]);
    }
    for (const fk of fks) {
      await pg.query('SAVEPOINT fk');
      try { await pg.query(`alter table ${fk.tbl} add constraint ${q(fk.conname)} ${fk.def}`); await pg.query('RELEASE SAVEPOINT fk'); }
      catch (e) {
        await pg.query('ROLLBACK TO SAVEPOINT fk');
        await pg.query(`alter table ${fk.tbl} add constraint ${q(fk.conname)} ${fk.def} not valid`);
        report.fkIssues.push(`${fk.tbl}.${fk.conname}: ${e.message} (re-added NOT VALID)`);
      }
    }
    await pg.query('COMMIT');
  } catch (e) { await pg.query('ROLLBACK'); console.error('MIGRATION ROLLED BACK:', e.message); process.exit(1); }
}

// Verification: counts + every value of every row
for (const t of common) {
  const types = Object.fromEntries(Object.entries(pgCols[t]).map(([c, r]) => [c, r.data_type]));
  const liteCols = lite.prepare(`pragma table_info(${q(t)})`).all().map((c) => c.name).filter((c) => types[c]);
  const key = types.id ? 'id' : liteCols[0];
  const a = lite.prepare(`select * from ${q(t)} order by ${q(key)}`).all();
  const b = (await pg.query(`select * from ${q(t)} order by ${q(key)}`)).rows;
  let diff = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    for (const c of liteCols) {
      const x = norm(a[i]?.[c], types[c]); const y = norm(b[i]?.[c], types[c]);
      if (x !== y && !(typeof x === 'number' && typeof y === 'number' && Math.abs(x - y) < 1e-9)) {
        diff++; if (report.mismatches.length < 20) report.mismatches.push({ t, row: a[i]?.[key], c, sqlite: x, pg: y });
      }
    }
  }
  report.tables.push({ t, sqlite: a.length, pg: b.length, valueDiffs: diff });
}
await pg.end();
const totalRows = report.tables.reduce((s, r) => s + r.sqlite, 0);
const bad = report.tables.filter((r) => r.sqlite !== r.pg || r.valueDiffs);
console.log(JSON.stringify({ tables: report.tables.length, totalRowsSqlite: totalRows, totalRowsPg: report.tables.reduce((s, r) => s + r.pg, 0), tablesWithDifferences: bad, onlyInSqlite: report.onlyInSqlite, onlyInPg: report.onlyInPg, droppedColumns: report.droppedColumns, fkIssues: report.fkIssues, sampleMismatches: report.mismatches }, null, 1));
fs.writeFileSync(sqlitePath + '.migration-report.json', JSON.stringify(report, null, 1));
