/**
 * Idempotent seed from scripts/seed/fixture.json (T-1.13).
 *
 *   npm run seed                       create what is missing, publish it
 *   npm run seed -- --dry-run          report what would change, write nothing
 *   npm run seed -- --update           also overwrite entries that already exist (same slug) with the fixture
 *   npm run seed -- --fixture <file>   use another fixture file (default scripts/seed/fixture.json)
 *   npm run seed -- --force            run again on a database that was already seeded (fills in missing entries)
 *
 * Runs once per database: a successful run records a marker, and later runs exit without changes unless
 * --force or --update is given. Entries an editor deleted or renamed therefore stay deleted.
 *
 * Safety:
 *   - Never deletes anything. Entries are matched by natural key (slug; FAQ question), so a second run creates nothing.
 *   - Refuses to run when NODE_ENV=production unless --allow-production is passed.
 *   - The content is placeholder (see fixture meta.notice). Media are not seeded; the site renders without images.
 */
const fs = require('fs');
const path = require('path');
const {
  COLLECTIONS, SINGLES, KEY_FIELD, DEFERRED_RELATIONS, seededRelations, hasDraftAndPublish, drainDatabase, loadStrapi,
} = require('./seed-shared.ts');

type Row = Record<string, any>;

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const UPDATE = args.has('--update');
const FORCE = args.has('--force');
const MARKER = { type: 'core', name: 'elite-seed' } as const;

async function main() {
  if (process.env.NODE_ENV === 'production' && !args.has('--allow-production')) {
    console.error('Refusing to seed with NODE_ENV=production. Pass --allow-production if this really is intended.');
    process.exit(1);
  }
  const argv = process.argv.slice(2);
  const fixtureArg = argv.indexOf('--fixture');
  const fixturePath = fixtureArg >= 0 ? path.resolve(argv[fixtureArg + 1]) : path.join(__dirname, 'fixture.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  console.log(`NOTE: ${fixture.meta.notice}`);
  if (DRY) console.log('Dry run: nothing will be written.');

  const app = await loadStrapi();
  const marker = app.store(MARKER);
  const seededAt = await marker.get({ key: 'completed_at' });
  if (seededAt && !FORCE && !UPDATE) {
    console.log(`This database was already seeded (${seededAt}). Nothing to do; pass --force to fill in missing entries again.`);
    await drainDatabase(app);
    await app.destroy();
    return;
  }
  app.log.level = 'error';
  const summary: Record<string, { created: number; updated: number; skipped: number }> = {};
  /** uid → natural key → documentId (existing or just created) */
  const ids = new Map<string, Map<string, string>>();
  const missing: string[] = [];
  /** uid → natural keys created or updated by this run */
  const touched = new Map<string, Set<string>>();

  const resolve = (target: string, key: unknown): string | null => {
    const id = ids.get(target)?.get(String(key));
    if (!id && key != null) missing.push(`${target} "${key}"`);
    return id ?? null;
  };

  /** Replaces the natural keys of seeded relations with documentIds; drops the relations in `skip`. */
  const withRelations = (uid: string, data: Row, skip: string[] = []): Row => {
    const out: Row = { ...data };
    for (const rel of seededRelations(app, uid)) {
      if (skip.includes(rel.field)) {
        delete out[rel.field];
        continue;
      }
      const value = data[rel.field];
      if (value === undefined) continue;
      out[rel.field] = rel.many
        ? (value ?? []).map((k: unknown) => resolve(rel.target, k)).filter(Boolean)
        : value == null ? null : resolve(rel.target, value);
    }
    return out;
  };

  const save = async (uid: string, documentId: string | null, data: Row): Promise<string> => {
    const docs = app.documents(uid);
    const doc = documentId ? await docs.update({ documentId, data }) : await docs.create({ data });
    if (hasDraftAndPublish(app, uid)) await docs.publish({ documentId: doc.documentId });
    return doc.documentId;
  };

  try {
    for (const uid of COLLECTIONS) {
      const key = KEY_FIELD[uid];
      const stats = (summary[uid] = { created: 0, updated: 0, skipped: 0 });
      const existing: Row[] = await app.documents(uid).findMany({ status: 'draft', fields: [key], limit: 10000 });
      const map = new Map<string, string>(existing.map((r) => [String(r[key]), r.documentId]));
      ids.set(uid, map);

      for (const row of fixture.collections[uid] ?? []) {
        const k = String(row[key]);
        const found = map.get(k) ?? null;
        if (found && !UPDATE) {
          stats.skipped++;
          continue;
        }
        const data = withRelations(uid, row, DEFERRED_RELATIONS[uid]);
        if (DRY) {
          found ? stats.updated++ : stats.created++;
          if (!found) map.set(k, `dry:${k}`);
          continue;
        }
        map.set(k, await save(uid, found, data));
        found ? stats.updated++ : stats.created++;
        if (!touched.has(uid)) touched.set(uid, new Set());
        touched.get(uid)!.add(k);
      }
    }

    // Second pass: self-relations (related trips) for the entries this run created or updated.
    for (const [uid, fields] of Object.entries(DEFERRED_RELATIONS) as [string, string[]][]) {
      if (DRY) continue;
      const key = KEY_FIELD[uid];
      for (const row of fixture.collections[uid] ?? []) {
        const k = String(row[key]);
        if (!touched.get(uid)?.has(k)) continue;
        // New entries with no related trips need nothing; with --update an empty list clears old links.
        if (!UPDATE && fields.every((f) => !row[f]?.length)) continue;
        const data = withRelations(uid, Object.fromEntries(fields.map((f) => [f, row[f]])));
        await save(uid, ids.get(uid)!.get(k)!, data);
      }
    }

    for (const uid of SINGLES) {
      const stats = (summary[uid] = { created: 0, updated: 0, skipped: 0 });
      const row = fixture.singles[uid];
      if (!row) continue;
      const existing = await app.documents(uid).findFirst({ status: 'draft', fields: ['id'] });
      if (existing && !UPDATE) {
        stats.skipped++;
        continue;
      }
      if (!DRY) await save(uid, existing?.documentId ?? null, withRelations(uid, row));
      existing ? stats.updated++ : stats.created++;
    }
    if (!DRY) await marker.set({ key: 'completed_at', value: new Date().toISOString() });
  } finally {
    await drainDatabase(app);
    await app.destroy();
  }

  console.table(summary);
  if (missing.length) {
    console.warn(`Unresolved relation keys (left empty): ${[...new Set(missing)].join(', ')}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
