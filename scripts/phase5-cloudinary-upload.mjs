/**
 * Phase 5 direct Cloudinary + pg image upload (T-5.05).
 * No Strapi server needed. Uploads JPEGs to Cloudinary, then registers
 * them in Strapi's files table and links them to trips/destinations.
 *
 * Usage:
 *   node --env-file-if-exists=.env.local scripts/phase5-cloudinary-upload.mjs [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRY = process.argv.includes('--dry-run');

const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME;
const API_KEY    = process.env.CLOUDINARY_API_KEY;
const API_SECRET = process.env.CLOUDINARY_API_SECRET;
const FOLDER     = process.env.CLOUDINARY_FOLDER || 'elite-himalayan-treks';

if (!CLOUD_NAME || !API_KEY || !API_SECRET) {
  console.error('Missing CLOUDINARY_* env vars'); process.exit(1);
}

const IMG_DIR = path.join(__dirname, '..', 'tmp', 'phase5-images');

// Image manifest — maps local file → entity
const IMAGES = [
  // --- Destinations ---
  { file: 'nepal-machhapuchhre-fishtail.jpg', entity_type: 'api::destination.destination', entity_slug: 'nepal', field: 'banner_image', alt: 'Machhapuchhre (Fishtail) peak above Nepal Himalayan landscape' },
  { file: 'bhutan-taktsang-tigers-nest.jpg',  entity_type: 'api::destination.destination', entity_slug: 'bhutan', field: 'banner_image', alt: "Tiger's Nest (Paro Taktsang) monastery perched on Bhutan cliffside" },
  { file: 'tibet-potala-palace-lhasa.jpg',    entity_type: 'api::destination.destination', entity_slug: 'tibet', field: 'banner_image', alt: 'Potala Palace overlooking Lhasa, Tibet' },
  // --- Trips ---
  { file: 'everest-base-camp-khumbu-trekking.jpg', entity_type: 'api::trip.trip', entity_slug: 'everest-base-camp-trek',       field: 'gallery', alt: 'Trekkers on the Everest Base Camp trail with Khumbu glacier views' },
  { file: 'nepal-annapurna-base-camp-trek.jpg',    entity_type: 'api::trip.trip', entity_slug: 'annapurna-base-camp-trek',     field: 'gallery', alt: 'Annapurna Base Camp trek through rhododendron forest and high ridges' },
  { file: 'poon-hill-sunrise-nepal-mountains.jpg', entity_type: 'api::trip.trip', entity_slug: 'ghorepani-poon-hill-trek',     field: 'gallery', alt: 'Sunrise from Poon Hill with Dhaulagiri and Annapurna panorama' },
  { file: 'manaslu-circuit-trek-nepal.jpg',        entity_type: 'api::trip.trip', entity_slug: 'manaslu-circuit-trek',         field: 'gallery', alt: 'Remote trail on the Manaslu Circuit with mountain backdrop' },
  { file: 'chitwan-rhinoceros-nepal.jpg',          entity_type: 'api::trip.trip', entity_slug: 'chitwan-jungle-safari',        field: 'gallery', alt: 'One-horned rhinoceros in Chitwan National Park, Nepal' },
  { file: 'langtang-valley-himalaya.jpg',          entity_type: 'api::trip.trip', entity_slug: 'langtang-valley-trek',         field: 'gallery', alt: 'Langtang Valley with Himalayan peaks and traditional Tamang village' },
  { file: 'gokyo-ri-lakes-everest-region.jpg',     entity_type: 'api::trip.trip', entity_slug: 'gokyo-lakes-trek',             field: 'gallery', alt: 'Gokyo Lakes turquoise water with Everest region peaks' },
  { file: 'bhutan-punakha-dzong.jpg',              entity_type: 'api::trip.trip', entity_slug: 'bhutan-cultural-tour',         field: 'gallery', alt: 'Punakha Dzong fortress at the confluence of rivers in Bhutan' },
  { file: 'upper-mustang-landscape.jpg',           entity_type: 'api::trip.trip', entity_slug: 'upper-mustang-trek',           field: 'gallery', alt: 'Eroded ochre cliffs and ancient cave dwellings of Upper Mustang' },
];

// ---------------------------------------------------------------------------
// Cloudinary upload helper
// ---------------------------------------------------------------------------
async function uploadToCloudinary(filePath, publicId) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { folder: FOLDER, public_id: publicId, timestamp };
  const sortedStr = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&');
  const signature = crypto.createHash('sha1').update(sortedStr + API_SECRET).digest('hex');

  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
  form.append('api_key', API_KEY);
  form.append('timestamp', String(timestamp));
  form.append('signature', signature);
  form.append('folder', FOLDER);
  form.append('public_id', publicId);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, {
    method: 'POST', body: form,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Cloudinary upload failed ${res.status}: ${err}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Connect to DB
// ---------------------------------------------------------------------------
const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('sslmode');
const client = new pg.Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: false } });
await client.connect();
console.log('Connected to database.\n');

// ---------------------------------------------------------------------------
// Pre-load entity IDs (trip + destination slugs → all row IDs)
// ---------------------------------------------------------------------------
const { rows: tripRows } = await client.query('SELECT id, slug FROM trips');
const { rows: destRows } = await client.query('SELECT id, slug FROM destinations');
const tripIds  = new Map(tripRows.map(r => [r.slug, r.id]));
const destIds  = new Map(destRows.map(r => [r.slug, r.id]));

function getEntityId(type, slug) {
  return type === 'api::trip.trip' ? tripIds.get(slug) : destIds.get(slug);
}

// ---------------------------------------------------------------------------
// Process each image
// ---------------------------------------------------------------------------
let uploaded = 0, skipped = 0;

for (const img of IMAGES) {
  const filePath = path.join(IMG_DIR, img.file);
  if (!fs.existsSync(filePath)) {
    console.log(`  SKIP ${img.file} — file not found`);
    skipped++;
    continue;
  }

  const entityId = getEntityId(img.entity_type, img.entity_slug);
  if (!entityId) {
    console.log(`  SKIP ${img.entity_slug} — entity not in DB`);
    skipped++;
    continue;
  }

  const baseName = path.basename(img.file, path.extname(img.file));
  const publicId = `${FOLDER}/${baseName}`;

  if (DRY) {
    console.log(`  [dry] ${img.file} → ${img.entity_slug}.${img.field}`);
    continue;
  }

  try {
    // Upload to Cloudinary
    console.log(`  Uploading ${img.file}...`);
    const result = await uploadToCloudinary(filePath, baseName);

    const now = new Date().toISOString();
    const docId = crypto.randomUUID();

    // Insert into Strapi files table
    const { rows: [file] } = await client.query(`
      INSERT INTO files (
        document_id, name, alternative_text, caption,
        width, height, hash, ext, mime, size,
        url, provider, provider_metadata, folder_path,
        created_at, updated_at, published_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      RETURNING id
    `, [
      docId,
      result.original_filename || baseName,
      img.alt,
      null,
      result.width,
      result.height,
      result.public_id.replace(/\//g, '_'),
      '.' + result.format,
      `image/${result.format}`,
      Math.round(result.bytes / 1024 * 100) / 100,
      result.secure_url,
      'cloudinary',
      JSON.stringify({ public_id: result.public_id, resource_type: 'image' }),
      `/${FOLDER}`,
      now, now, now,
    ]);

    // Link to entity — all rows with this slug (draft + published)
    const entityRows = img.entity_type === 'api::trip.trip'
      ? tripRows.filter(r => r.slug === img.entity_slug)
      : destRows.filter(r => r.slug === img.entity_slug);

    for (const row of entityRows) {
      await client.query(`
        INSERT INTO files_related_mph (file_id, related_id, related_type, field, "order")
        VALUES ($1, $2, $3, $4, $5)
      `, [file.id, row.id, img.entity_type, img.field, 1]);
    }

    console.log(`  ✓ ${img.file} → ${result.secure_url.split('/').slice(-1)[0]}`);
    uploaded++;
  } catch (err) {
    console.error(`  ✗ ${img.file}: ${err.message}`);
  }
}

await client.end();
console.log(`\nDone. Uploaded: ${uploaded}, Skipped: ${skipped}`);
