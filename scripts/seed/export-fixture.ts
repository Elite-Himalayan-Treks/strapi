/**
 * Writes the published site content to scripts/seed/fixture.json (T-1.13).
 *
 *   node --env-file=.env.local --experimental-strip-types scripts/seed/export-fixture.ts [--out <file>]
 *
 * Read-only against the database. Exports published entries only, without media, ids or timestamps.
 * Not exported: reviews and video reviews (authenticity unconfirmed), departures (dated), team, partners,
 * offices and company documents (removed or unpublished in T-1.09), inquiries, bookings, payments, newsletter.
 */
const fs = require('fs');
const path = require('path');
const { createStrapi, compileStrapi } = require('@strapi/strapi');
const { COLLECTIONS, SINGLES, KEY_FIELD, buildPopulate, toFixture, drainDatabase } = require('./seed-shared.ts');

const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(__dirname, 'fixture.json');

async function main() {
  const app = await createStrapi(await compileStrapi()).load();
  app.log.level = 'error';
  const fixture: Record<string, any> = {
    meta: {
      notice:
        'PLACEHOLDER CONTENT for development, demos and clean installs. Phase 5 replaces it with researched, ' +
        'reviewed content. No images are included (Pixabay images are added in Phase 5).',
      exportedAt: new Date().toISOString(),
    },
    collections: {},
    singles: {},
  };
  try {
    for (const uid of COLLECTIONS) {
      const rows = await app.documents(uid).findMany({
        status: 'published',
        populate: buildPopulate(app, uid),
        limit: 1000,
      });
      // Sorted here, not by the database, so the file does not depend on the database's collation.
      const key = KEY_FIELD[uid];
      rows.sort((a: any, b: any) => (String(a[key]) < String(b[key]) ? -1 : String(a[key]) > String(b[key]) ? 1 : 0));
      fixture.collections[uid] = rows.map((r: any) => toFixture(app, uid, r));
      console.log(`${uid}: ${rows.length}`);
    }
    for (const uid of SINGLES) {
      const row = await app.documents(uid).findFirst({ status: 'published', populate: buildPopulate(app, uid) });
      fixture.singles[uid] = toFixture(app, uid, row);
      console.log(`${uid}: ${row ? 1 : 0}`);
    }
    fs.writeFileSync(OUT, JSON.stringify(fixture, null, 2) + '\n');
    console.log(`Wrote ${path.relative(process.cwd(), OUT)} (${fs.statSync(OUT).size} bytes)`);
  } finally {
    await drainDatabase(app);
    await app.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
