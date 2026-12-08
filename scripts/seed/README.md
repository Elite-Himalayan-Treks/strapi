# Seed data

`fixture.json` holds the site's **placeholder** content. Phase 5 replaces it with researched and reviewed content.

| Content | Entries |
|---|---|
| Destinations | 3 (Nepal, Bhutan, Tibet) |
| Regions | 12 |
| Activities | 6 |
| Trips | 28 (trekking, tours, peak climbing) |
| Blog posts | 10 |
| Blog categories | 4 |
| FAQs | 21 |
| Static pages | 5 |

It also holds the site settings, homepage, header, footer and About texts.

## What it leaves out

- **Media:** the site renders without images, and Pixabay images come in Phase 5.
- **Reviews and video reviews:** their authenticity is not confirmed.
- **Departures:** they carry dates that go stale.
- **Team, partners, offices and company documents:** removed or unpublished in T-1.09.
- **Inquiries, bookings, payments and newsletter entries.**

## Commands

```bash
npm run seed                      # create what is missing and publish it
npm run seed -- --dry-run         # report only, write nothing
npm run seed -- --update          # also overwrite entries with the same slug from the fixture
npm run seed:export               # rewrite fixture.json from the database's published content
```

`npm run seed:export` reads the database named in your env (or `.env.local`), so run it against the database you mean to copy.

## How it behaves

- **Safe to re-run:** entries are matched by slug (FAQs by their question). A second run creates nothing, and the seed never deletes.
- **Relations:** stored as slugs and resolved on import, so the file works in any database.
- **Production:** the seed refuses to run when `NODE_ENV=production` unless you pass `--allow-production`.
- **Old script:** `scripts/seed-testdata.js` is deprecated. It wipes all content and re-creates the pre-rebrand data, so it only runs with `SEED_TESTDATA_CONFIRM_WIPE=yes`.

## Verified (2026-12-08, T-1.13)

These checks ran on an empty PostgreSQL 18 database:

1. **First run:** created all entries.
2. **Second run:** created 0 and skipped all of them.
3. **`--update` test:** a test fixture filled in related trips on both the draft and the published version, and the real fixture then cleared them again.
4. **Round trip:** an export of the seeded database is identical to `fixture.json`.
5. **Frontend:** 11 pages render with HTTP 200 and seeded content.
