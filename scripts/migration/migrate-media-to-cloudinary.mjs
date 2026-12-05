// Move Strapi local uploads (public/uploads) to Cloudinary and rewrite the `files` rows in PostgreSQL.
// Usage: node migrate-media-to-cloudinary.mjs <backend .env file> [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const BACKEND = fileURLToPath(new URL('../..', import.meta.url));
const req = createRequire(BACKEND + '/package.json');
const { Client } = req('pg');
const provReq = createRequire(req.resolve('@strapi/provider-upload-cloudinary'));
const cloudinary = provReq('cloudinary').v2;

const [envPath, flag] = process.argv.slice(2);
const dry = flag === '--dry-run';
const env = Object.fromEntries(fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
  .filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l))
  .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')]; }));
cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
const folder = env.CLOUDINARY_FOLDER || 'elite-himalayan-treks';
const url = new URL(env.DATABASE_URL); url.searchParams.delete('sslmode');
const pg = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: false } });

async function push(hash, ext, mime) {
  const local = path.join(BACKEND, 'public', 'uploads', hash + ext);
  if (!fs.existsSync(local)) throw new Error('missing on disk: ' + local);
  const resource_type = mime?.startsWith('image/') ? 'image' : mime?.startsWith('video/') ? 'video' : 'raw';
  if (dry) return { url: `https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/${resource_type}/upload/${folder}/${hash}${ext}`, provider_metadata: { public_id: `${folder}/${hash}`, resource_type } };
  const r = await cloudinary.uploader.upload(local, { public_id: hash, folder, resource_type, overwrite: true, unique_filename: false });
  return { url: r.secure_url, provider_metadata: { public_id: r.public_id, resource_type: r.resource_type } };
}

await pg.connect();
const rows = (await pg.query("select id, hash, ext, mime, formats from files where provider = 'local' order by id")).rows;
const report = { rows: rows.length, uploaded: 0, variants: 0, errors: [] };
for (const row of rows) {
  try {
    const main = await push(row.hash, row.ext, row.mime);
    let formats = row.formats;
    if (formats && typeof formats === 'object') {
      for (const key of Object.keys(formats)) {
        const f = formats[key];
        const up = await push(f.hash, f.ext, f.mime || row.mime);
        formats[key] = { ...f, url: up.url, provider_metadata: up.provider_metadata };
        report.variants++;
      }
    }
    if (!dry) {
      await pg.query("update files set url = $1, provider = 'cloudinary', provider_metadata = $2, formats = $3 where id = $4",
        [main.url, JSON.stringify(main.provider_metadata), formats ? JSON.stringify(formats) : null, row.id]);
    }
    report.uploaded++;
  } catch (e) { report.errors.push({ id: row.id, hash: row.hash, error: e.message || String(e) }); }
}
const left = (await pg.query("select provider, count(*)::int n from files group by provider")).rows;
await pg.end();
console.log(JSON.stringify({ dry, ...report, filesByProviderAfter: left }, null, 1));
