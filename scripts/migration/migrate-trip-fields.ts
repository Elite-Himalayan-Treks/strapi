/**
 * T-1.06: fill the structured trip fields from the legacy free-text fields.
 *
 *   node --env-file=.env.local --experimental-strip-types scripts/migration/migrate-trip-fields.ts           # dry run (report only)
 *   node --env-file=.env.local --experimental-strip-types scripts/migration/migrate-trip-fields.ts --apply   # write
 *
 * - Only empty structured fields are filled, so re-running is safe and never overwrites editor work.
 * - Text that does not parse cleanly is left for an editor (reported as "manual").
 * - Legacy fields are not changed. The frontend keeps reading them until Phase 3 switches over.
 * - A trip whose draft differs from its published version is updated as a draft only (not published), so
 *   unpublished editor changes never go live by accident.
 * Back up the database first.
 */
import { createRequire } from 'node:module';
import {
  itineraryLength,
  parseBulletList,
  parseGearList,
  parseItinerary,
  parseMaxAltitude,
  parseSeasons,
  serviceTypeFor,
} from './trip-legacy-parse.ts';

const require = createRequire(import.meta.url);
const { createStrapi, compileStrapi } = require('@strapi/strapi');

const UID = 'api::trip.trip';
const LEGACY = [
  'title', 'destination', 'max_altitude', 'best_season', 'highlights', 'itinerary',
  'cost_include', 'cost_exclude', 'equipment', 'duration_days',
] as const;

type Row = Record<string, any>;
const isEmpty = (v: unknown) => v == null || (Array.isArray(v) && v.length === 0);
const legacyKey = (t: Row) => JSON.stringify(LEGACY.map((k) => t[k] ?? null));

async function main() {
  const apply = process.argv.includes('--apply');
  const app = await createStrapi(await compileStrapi()).load();
  const docs = app.documents(UID);
  const populate = {
    activity: { fields: ['slug'] },
    destination_ref: { fields: ['name'] },
    itinerary_days: true,
    includes: true,
    excludes: true,
    highlight_items: true,
    gear_list: true,
    best_seasons: true,
  };
  const report: Row[] = [];
  const manual: string[] = [];
  try {
    const destinations: Row[] = await app
      .documents('api::destination.destination')
      .findMany({ fields: ['name'], status: 'published', limit: 100 });
    const drafts: Row[] = await docs.findMany({ status: 'draft', populate, limit: 1000 });

    for (const t of drafts) {
      const published: Row | null = await docs.findOne({ documentId: t.documentId, status: 'published' });
      const data: Row = {};
      const note = (field: string) => manual.push(`${t.slug}: ${field}`);

      if (!t.service_type) data.service_type = serviceTypeFor(t.activity?.slug);
      if (!t.destination_ref && t.destination) {
        const d = destinations.find((x) => x.name.toLowerCase() === String(t.destination).trim().toLowerCase());
        if (d) data.destination_ref = d.documentId;
        else note(`destination "${t.destination}" has no matching Destination entry`);
      }
      if (t.max_altitude_m == null && t.max_altitude) {
        const m = parseMaxAltitude(t.max_altitude);
        if (m) data.max_altitude_m = m;
        else note('max_altitude');
      }
      if (isEmpty(t.best_seasons) && t.best_season) {
        const s = parseSeasons(t.best_season);
        if (s) data.best_seasons = s.map((season) => ({ season }));
        else note('best_season');
      }
      if (isEmpty(t.itinerary_days) && t.itinerary) {
        const days = parseItinerary(t.itinerary);
        if (days) {
          data.itinerary_days = days;
          if (t.duration_days && itineraryLength(days) !== t.duration_days) {
            note(`itinerary covers ${itineraryLength(days)} days but duration_days is ${t.duration_days} (converted; content check needed)`);
          }
        } else note('itinerary');
      }
      for (const [legacy, target, shape] of [
        ['cost_include', 'includes', (s: string) => ({ description: s })],
        ['cost_exclude', 'excludes', (s: string) => ({ description: s })],
        ['highlights', 'highlight_items', (s: string) => ({ title: s.slice(0, 255) })],
      ] as const) {
        if (isEmpty(t[target]) && t[legacy]) {
          const items = parseBulletList(t[legacy]);
          if (items) data[target] = items.map(shape);
          else note(legacy);
        }
      }
      if (isEmpty(t.gear_list) && t.equipment) {
        const gear = parseGearList(t.equipment);
        if (gear) data.gear_list = gear.map((name) => ({ name: name.slice(0, 255), recommended: true }));
        else note('equipment');
      }

      const inSync = !published || legacyKey(published) === legacyKey(t);
      const fields = Object.keys(data);
      // An earlier interrupted run may have written the draft but not published it yet.
      const publishPending = Boolean(published && inSync && published.service_type == null);
      report.push({
        slug: t.slug,
        fields: fields.length,
        days: data.itinerary_days?.length ?? '',
        publish: published ? (inSync ? (fields.length || publishPending ? 'yes' : 'up to date') : 'NO (draft differs)') : 'draft only',
      });
      if (!apply || (!fields.length && !publishPending)) continue;
      if (fields.length) await docs.update({ documentId: t.documentId, data });
      if (published && inSync) await docs.publish({ documentId: t.documentId });
    }
  } finally {
    console.table(report);
    console.log(manual.length ? `Needs an editor (${manual.length}):\n- ${manual.join('\n- ')}` : 'Everything parsed cleanly.');
    console.log(apply ? 'APPLIED' : 'DRY RUN (nothing written). Re-run with --apply to write.');
    await app.destroy();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
