# Backend deployment (Strapi 5 + PostgreSQL)

This covers the Strapi backend on its own. The full-stack production setup, with the frontend, a reverse proxy and HTTPS, comes in Phase 6.

## 1. Run with Docker

```bash
cp .env.example .env                          # set the six secrets and DATABASE_PASSWORD (see the comments in the file)
docker compose --profile seed up -d --build   # first run on an empty database, with placeholder content
docker compose up -d                          # every later run, and any database that holds real content
docker compose logs -f strapi
```

The stack has three services:

1. **`postgres`** (PostgreSQL 17) starts, with its data in the `pgdata` volume.
2. **`seed`** runs only with `--profile seed`, once PostgreSQL is healthy.
   - It creates the tables, adds the placeholder content and exits.
   - It runs once per database: it records a marker, so later runs change nothing and entries an editor deleted stay deleted.
   - **Never enable this profile against a production database.**
3. **`strapi`** starts once PostgreSQL is healthy, and after the seed when the profile is on.
   - It serves http://127.0.0.1:1337 (admin panel at `/admin`).
   - It binds to the loopback interface only. Put a reverse proxy with HTTPS in front, or set `STRAPI_BIND=0.0.0.0` to expose it directly.
   - `STRAPI_PORT` sets the host port.
   - Uploads go to the `uploads` volume when Cloudinary is not configured.

**First admin user:** open `/admin` and create it. Nothing is created automatically.

**Stopping:**
- `docker compose down` keeps the data.
- `docker compose down -v` **deletes** the database and the uploads.

**What the image contains:**
- It is a multi-stage build on `node:22.23.5-alpine` with pnpm 10.34.9 and a frozen lockfile.
- The runtime runs as the non-root `node` user.
- It holds production dependencies only, plus the compiled `dist/`, `public/`, `database/migrations` and `scripts/seed`.
- No env file is copied in, and `.dockerignore` excludes `.env*` and local data.

## 2. Configuration

Every variable is documented in `.env.example`.

**Secrets:**
- `APP_KEYS`, `API_TOKEN_SALT`, `ADMIN_JWT_SECRET`, `TRANSFER_TOKEN_SALT`, `JWT_SECRET` and `ENCRYPTION_KEY` must be unique and random for each environment.
- Generate each one with:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```

**Database:**
- Outside Docker, use `DATABASE_URL` (for example Aiven).
- Turn SSL verification on in production: provide the provider's CA certificate with `DATABASE_SSL_CA_FILE` (or `DATABASE_SSL_CA`).
- Never set `DATABASE_SSL_REJECT_UNAUTHORIZED=false` in production.

## 3. Health checks

| Endpoint | Meaning | Use for |
|---|---|---|
| `GET /_health` | `204` when the HTTP server is up (Strapi built-in) | container `HEALTHCHECK` (in the Dockerfile) |
| `GET /api/health` | `200 {"status":"ok","database":"ok"}` when the database answers within 3 s, otherwise `503` | uptime monitors and load balancers |

`/api/health` is public, rate-limited (120 per minute per client) and not cached. It returns no version or error details.

## 4. Uploads

- **Cloudinary:** used when `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` are set (decision D-007). This is the production setting. Files live in the Cloudinary account, in the folder named by `CLOUDINARY_FOLDER`.
- **Local disk:** without Cloudinary, files go to `public/uploads`. In Docker that is the `uploads` volume, which you must back up yourself.
- **Upload types:** images, video, audio, PDF and Office documents are allowed. Executables are refused (`config/plugins.ts`).

## 5. Backups

**Database, Docker stack:**
```bash
# dump (custom format, compressed). Uses the database name and user from the postgres container's env.
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > backup-$(date +%F).dump
# restore into an empty database
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backup-YYYY-MM-DD.dump
```

**Database, managed PostgreSQL (Aiven):**
- The provider takes automatic backups. How long they are kept depends on the plan, so check it in the console before go-live.
- Also take your own `pg_dump` before every migration or seed, as the project rules require:
  ```bash
  pg_dump "$DATABASE_URL" -Fc > backup.dump
  ```

**Uploads:**
- Cloudinary files stay in the Cloudinary account.
- Local uploads can be archived from the volume:
  ```bash
  docker run --rm -v <project>_uploads:/data -v "$PWD":/out alpine tar czf /out/uploads.tgz -C /data .
  ```
  Compose prefixes volume names with the project name (by default the folder name); `docker volume ls` shows it.

**How often:** a daily database dump, kept for at least 14 days, with one copy stored off the server. Test a restore before launch.

## 6. Before going live

These items are tracked in the frontend repo, in `tracking/PROJECT_STATUS.md`.

**Settings to change:**
- **`CORS_ORIGINS`:** set it to the production frontend domain or domains only.
- **Database SSL:** verify it with the provider's CA certificate.
- **`INTERNAL_PROXY_SECRET`:** set the same value in the backend and the frontend.
- **`BOOKING_ENABLED`:** keep it `false` until the company is registered and the owner approves. Live 2C2P credentials need the owner's written approval.

**Lock down and clean up:**
- **API documentation:** `/documentation` is off in production. Leave `DOCUMENTATION_ENABLED` unset.
- **Database connections:** keep `DATABASE_POOL_MAX` within the provider's connection limit. The current Aiven plan allows 15 connections in total (including its own workers), so use 5 or fewer per Strapi instance.
- **API tokens:** review them in the admin panel and revoke the ones you don't use.
- **Permissions:** role permissions come from code (`src/utils/permissions-matrix.ts`, documented in the frontend repo's `docs/PERMISSIONS.md`). Don't edit them in the admin panel.
