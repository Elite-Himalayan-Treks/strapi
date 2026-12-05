# One-off migration scripts (2026-12-05)

Used to move the dev data from SQLite to PostgreSQL and the media from `public/uploads` to Cloudinary.
Kept for the record and for re-running against a fresh database. See the frontend repo `tracking/DECISIONS.md` D-007.

1. Back up the SQLite file (`.tmp/data.db`).
2. Start Strapi once against the empty Postgres DB so it creates the schema, then stop it.
3. `node scripts/migration/migrate-sqlite-to-pg.mjs <path/to/data.db> .env`
   Copies every table in one transaction, then compares every value of every row. `--verify-only` re-runs just the check.
4. `node scripts/migration/migrate-media-to-cloudinary.mjs .env --dry-run`, then without `--dry-run`.
   Uploads originals and resized variants and rewrites the `files` rows. It skips rows already on Cloudinary.

Both scripts read `DATABASE_URL` and the `CLOUDINARY_*` variables from the given env file. Node 22+ is required (`node:sqlite`).
