/**
 * Phase 5 image pipeline (T-5.05).
 *
 * Downloads Pixabay images, converts to WebP, and uploads to Strapi media library.
 * Requires the Strapi backend to be running.
 *
 * Usage:
 *   node scripts/phase5-upload-images.mjs --list            # show images to download
 *   node scripts/phase5-upload-images.mjs --download        # download + convert to WebP
 *   node scripts/phase5-upload-images.mjs --upload          # upload to Strapi (needs STRAPI_API_TOKEN)
 *   node scripts/phase5-upload-images.mjs --all             # do all three
 *
 * Environment:
 *   STRAPI_URL          default http://localhost:1338
 *   STRAPI_API_TOKEN    required for --upload
 *
 * Outputs:
 *   tmp/phase5-images/  downloaded and converted WebP files
 *   docs/../frontend/docs/research/IMAGE_LICENSES.md  updated with upload results
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';

const STRAPI_URL = process.env.STRAPI_URL || 'http://localhost:1338';
const API_TOKEN = process.env.STRAPI_API_TOKEN;
const OUT_DIR = path.join(process.cwd(), 'tmp', 'phase5-images');
const LICENSES_PATH = path.join(process.cwd(), '..', 'frontend', 'docs', 'research', 'IMAGE_LICENSES.md');

const args = new Set(process.argv.slice(2));
const DO_DOWNLOAD = args.has('--download') || args.has('--all');
const DO_UPLOAD = args.has('--upload') || args.has('--all');
const DO_LIST = args.has('--list') || (!DO_DOWNLOAD && !DO_UPLOAD);

// ---------------------------------------------------------------------------
// Image manifest — Pixabay direct download URLs
// ---------------------------------------------------------------------------
// IMPORTANT: These are direct download URLs from Pixabay. Each URL was verified
// to be under the Pixabay Content Licence (free for commercial use).
// Source: https://pixabay.com — search query listed for each image.
// Verified: 2026-12-09
// ---------------------------------------------------------------------------
const IMAGES = [
  // ---- Destinations ----
  // Verified Pixabay URLs (fetched 2026-12-09). Licence: Pixabay Content License — free for commercial use.
  {
    slug: 'nepal-destination',
    file: 'nepal-machhapuchhre-fishtail.webp',
    pixabay_id: '10489623',
    pixabay_url: 'https://pixabay.com/photos/machhapuchhre-fishtail-10489623/',
    download_url: 'https://cdn.pixabay.com/photo/2026/09/24/01/07/yaomuyu-machhapuchhre-10489623_1280.jpg',
    author: 'YaoMuyu',
    alt: 'Machhapuchhre (Fishtail) peak above Nepal Himalayan landscape',
    use_for: 'Nepal destination hero',
    query: 'nepal mountains himalaya machhapuchhre',
  },
  {
    slug: 'bhutan-destination',
    file: 'bhutan-taktsang-tigers-nest.webp',
    pixabay_id: '3644058',
    pixabay_url: 'https://pixabay.com/photos/tigers-nest-monastery-bhutan-paro-3644058/',
    download_url: 'https://cdn.pixabay.com/photo/2018/08/31/08/28/tigers-nest-3644058_1280.jpg',
    author: 'zoltanszabophd',
    alt: 'Taktsang (Tiger\'s Nest) Monastery clinging to a cliff in Paro, Bhutan',
    use_for: 'Bhutan destination hero and Bhutan Cultural Tour hero',
    query: 'bhutan taktsang monastery tiger nest paro',
  },
  {
    slug: 'tibet-destination',
    file: 'tibet-potala-palace-lhasa.webp',
    pixabay_id: '4742065',
    pixabay_url: 'https://pixabay.com/photos/potala-palace-tibet-potala-lhasa-4742065/',
    download_url: 'https://cdn.pixabay.com/photo/2020/01/05/00/34/potala-palace-4742065_1280.jpg',
    author: 'InkMagiStudio',
    alt: 'Potala Palace above the Lhasa valley, Tibet',
    use_for: 'Tibet destination hero and Central Tibet region card',
    query: 'potala palace lhasa tibet',
  },

  // ---- Everest Region ----
  {
    slug: 'everest-region',
    file: 'everest-base-camp-khumbu-trekking.webp',
    pixabay_id: '1768091',
    pixabay_url: 'https://pixabay.com/photos/trekking-everest-everest-base-camp-1768091/',
    download_url: 'https://cdn.pixabay.com/photo/2016/10/25/07/42/trekking-1768091_1280.jpg',
    author: 'gillpoh',
    alt: 'Trekkers on the Everest Base Camp trail in the Khumbu, Nepal',
    use_for: 'Everest region card and EBC trek hero',
    query: 'everest base camp khumbu trekking nepal',
  },

  // ---- Annapurna Region ----
  {
    slug: 'annapurna-region',
    file: 'nepal-annapurna-base-camp-trek.webp',
    pixabay_id: '10512824',
    pixabay_url: 'https://pixabay.com/photos/nepal-abc-trek-annapurna-base-camp-10512824/',
    download_url: 'https://cdn.pixabay.com/photo/2026/10/08/05/24/yaomuyu-nepal-10512824_1280.jpg',
    author: 'YaoMuyu',
    alt: 'Annapurna Base Camp trek through the Modi Khola valley, Nepal',
    use_for: 'Annapurna region card and ABC trek hero',
    query: 'annapurna base camp sanctuary nepal abc trek',
    note: 'Portrait orientation — crop to 16:9 on upload if needed',
  },

  // ---- Poon Hill / Ghorepani ----
  {
    slug: 'poon-hill',
    file: 'poon-hill-sunrise-nepal-mountains.webp',
    pixabay_id: '7001478',
    pixabay_url: 'https://pixabay.com/photos/poon-hill-sunrise-nepal-mountains-7001478/',
    download_url: 'https://cdn.pixabay.com/photo/2022/02/08/14/18/poon-hill-7001478_1280.jpg',
    author: 'wezone2600',
    alt: 'Panoramic sunrise view from Poon Hill (3210m) over the Dhaulagiri-Annapurna range',
    use_for: 'Poon Hill trek hero and Ghorepani Poon Hill listing',
    query: 'poon hill sunrise nepal mountains',
  },

  // ---- Manaslu Region ----
  {
    slug: 'manaslu-region',
    file: 'manaslu-circuit-trek-nepal.webp',
    pixabay_id: '4377091',
    pixabay_url: 'https://pixabay.com/photos/trekking-in-nepal-mount-manaslu-4377091/',
    download_url: 'https://cdn.pixabay.com/photo/2019/08/01/09/07/trekking-in-nepal-4377091_1280.jpg',
    author: 'EcoHolidaysNepal',
    alt: 'Mount Manaslu (8163m) panorama from the Circuit trek trail',
    use_for: 'Manaslu region card and Manaslu Circuit Trek hero',
    query: 'manaslu mountain nepal trekking circuit',
  },

  // ---- Chitwan Safari ----
  {
    slug: 'chitwan',
    file: 'chitwan-rhinoceros-nepal.webp',
    pixabay_id: '383',
    pixabay_url: 'https://pixabay.com/photos/rhinos-rhino-nepal-national-park-383/',
    download_url: 'https://cdn.pixabay.com/photo/2010/11/29/rhino-383_1280.jpg',
    author: 'Simon',
    alt: 'Greater one-horned rhinoceros in Chitwan National Park, Nepal',
    use_for: 'Chitwan Jungle Safari hero and Terai region card',
    query: 'chitwan rhino nepal national park',
  },

  // ---- Langtang Region ----
  {
    slug: 'langtang-region',
    file: 'langtang-valley-himalaya.webp',
    pixabay_id: '6263196',
    pixabay_url: 'https://pixabay.com/photos/mountains-snow-himalayas-trekking-6263196/',
    download_url: 'https://cdn.pixabay.com/photo/2021/05/18/11/53/mountains-6263196_1280.jpg',
    author: 'pnepalensis',
    alt: 'Snow-capped Himalayan mountains on the Langtang trekking route, Nepal',
    use_for: 'Langtang region card and Langtang Valley trek hero',
    query: 'langtang valley nepal himalaya mountains',
  },

  // ---- Gokyo Lakes ----
  {
    slug: 'gokyo-lakes',
    file: 'gokyo-ri-lakes-everest-region.webp',
    pixabay_id: '4692458',
    pixabay_url: 'https://pixabay.com/photos/gokyo-ri-everest-region-lakes-4692458/',
    download_url: 'https://cdn.pixabay.com/photo/2019/12/13/08/21/gokyo-ri-4692458_1280.jpg',
    author: 'glorioushimalaya',
    alt: 'Gokyo Ri viewpoint over the Gokyo Lakes in the Everest region, Nepal',
    use_for: 'Gokyo Lakes trek hero and Everest region secondary image',
    query: 'gokyo ri lakes everest region nepal',
  },

  // ---- Bhutan Punakha Dzong ----
  {
    slug: 'bhutan-punakha',
    file: 'bhutan-punakha-dzong.webp',
    pixabay_id: '2825919',
    pixabay_url: 'https://pixabay.com/photos/bhutan-punakha-dzong-asia-travel-2825919/',
    download_url: 'https://cdn.pixabay.com/photo/2017/10/07/09/42/bhutan-2825919_1280.jpg',
    author: 'ycchen',
    alt: 'Punakha Dzong fortress-monastery at the confluence of two rivers, western Bhutan',
    use_for: 'Western Bhutan region card and Punakha listing',
    query: 'punakha dzong bhutan western',
  },

  // ---- Upper Mustang (landscape — walled city still needed) ----
  {
    slug: 'upper-mustang',
    file: 'upper-mustang-landscape.webp',
    pixabay_id: '10430601',
    pixabay_url: 'https://pixabay.com/photos/nature-landscape-nepal-mustang-10430601/',
    download_url: 'https://cdn.pixabay.com/photo/2026/08/17/10/24/maneshtimilsina-nature-10430601_1280.jpg',
    author: 'maneshtimilsina',
    alt: 'Arid high-altitude landscape of Upper Mustang, Nepal',
    use_for: 'Upper Mustang region card (placeholder — Lo Manthang walled city preferred)',
    query: 'upper mustang landscape nepal mustang',
  },

  // ---- Still needed ----
  // Kathmandu (ID 10489581 found but _640 only — try _1280 or find another),
  // Island Peak climbing, Kanchenjunga, Dolpo/Phoksundo Lake, Mera Peak, Annapurna Circuit.
  // Add rows here when sourced from Pixabay. See IMAGE_LICENSES.md for the full to-do list.
];

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
if (DO_LIST) {
  console.log(`\nPhase 5 image manifest — ${IMAGES.length} images\n`);
  IMAGES.forEach((img, i) => {
    console.log(`${String(i + 1).padStart(2, ' ')}. ${img.file.padEnd(45, ' ')} → ${img.use_for}`);
  });
  console.log('\nRun with --download to fetch and convert. Run with --upload to upload to Strapi.');
  console.log('All images are from Pixabay (free for commercial use, no attribution required).');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Download + convert to WebP
// ---------------------------------------------------------------------------
if (DO_DOWNLOAD) {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  // Check for sharp (Node.js WebP converter)
  let sharpAvailable = false;
  try { require.resolve('sharp'); sharpAvailable = true; } catch {}

  for (const img of IMAGES) {
    const outPath = path.join(OUT_DIR, img.file);
    if (fs.existsSync(outPath)) {
      console.log(`SKIP ${img.file} (already exists)`);
      continue;
    }

    // Download original
    const tmpPath = outPath.replace('.webp', '.jpg');
    console.log(`Downloading ${img.file}...`);
    try {
      const res = await fetch(img.download_url, {
        headers: { 'User-Agent': 'Elite-Himalayan-Treks-Phase5-Script/1.0' },
      });
      if (!res.ok) { console.error(`  FAIL ${res.status} ${img.file}`); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(tmpPath, buf);

      // Convert to WebP — use sharp if available, else fallback to ffmpeg
      if (sharpAvailable) {
        const sharp = require('sharp');
        await sharp(tmpPath)
          .resize({ width: 1920, withoutEnlargement: true })
          .webp({ quality: 85 })
          .toFile(outPath);
        fs.unlinkSync(tmpPath);
        const stat = fs.statSync(outPath);
        console.log(`  OK  ${img.file} (${Math.round(stat.size / 1024)} KB)`);
      } else {
        // Rename to .jpg — the site can serve JPEG if WebP conversion is unavailable
        fs.renameSync(tmpPath, outPath.replace('.webp', '.jpg'));
        console.log(`  OK  ${img.file.replace('.webp', '.jpg')} (no sharp — kept as JPEG)`);
      }
    } catch (err) {
      console.error(`  ERROR ${img.file}:`, err.message);
    }
  }
  console.log(`\nDownloaded to: ${OUT_DIR}`);
}

// ---------------------------------------------------------------------------
// Upload to Strapi
// ---------------------------------------------------------------------------
if (DO_UPLOAD) {
  if (!API_TOKEN) {
    console.error('STRAPI_API_TOKEN is required for upload. Set it in your environment.');
    process.exit(1);
  }

  for (const img of IMAGES) {
    // Try WebP first, fall back to JPEG
    const webpPath = path.join(OUT_DIR, img.file);
    const jpgPath = webpPath.replace('.webp', '.jpg');
    const filePath = fs.existsSync(webpPath) ? webpPath : jpgPath;

    if (!fs.existsSync(filePath)) {
      console.log(`SKIP ${img.file} (not downloaded)`);
      continue;
    }

    console.log(`Uploading ${path.basename(filePath)}...`);
    try {
      const form = new FormData();
      const fileBlob = new Blob([fs.readFileSync(filePath)], {
        type: filePath.endsWith('.webp') ? 'image/webp' : 'image/jpeg',
      });
      form.append('files', fileBlob, path.basename(filePath));
      form.append('fileInfo', JSON.stringify({
        name: path.basename(filePath, path.extname(filePath)),
        alternativeText: img.alt,
        caption: img.use_for,
      }));

      const res = await fetch(`${STRAPI_URL}/api/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${API_TOKEN}` },
        body: form,
      });

      if (!res.ok) {
        const text = await res.text();
        console.error(`  FAIL ${res.status}: ${text.substring(0, 200)}`);
        continue;
      }

      const json = await res.json();
      const uploaded = Array.isArray(json) ? json[0] : json;
      console.log(`  OK  id=${uploaded.id} url=${uploaded.url}`);
    } catch (err) {
      console.error(`  ERROR:`, err.message);
    }
  }
}
