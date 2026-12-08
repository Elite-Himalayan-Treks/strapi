/**
 * Shared model walker for the seed export/import (T-1.13).
 *
 * The fixture holds the site's editorial content without media and without ids: relations are stored
 * as the target's natural key (its slug), so the same file can be imported into any empty database.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// Strapi's CommonJS build (its ESM build does not load under plain Node).
const requireCjs = createRequire(import.meta.url);

type Row = Record<string, any>;

/** Content types the seed covers, in import order (relation targets first). */
export const COLLECTIONS = [
  'api::destination.destination',
  'api::activity.activity',
  'api::blog-category.blog-category',
  'api::region.region',
  'api::trip.trip',
  'api::blog.blog',
  'api::faq.faq',
  'api::static-page.static-page',
] as const;

export const SINGLES = [
  'api::site-setting.site-setting',
  'api::homepage.homepage',
  'api::header.header',
  'api::footer.footer',
  'api::about.about',
] as const;

/**
 * Natural key per collection: what identifies "the same entry" across databases.
 * Every relation target in the seed has a unique slug; FAQs (never a relation target) use their question.
 */
export const KEY_FIELD: Record<string, string> = {
  'api::destination.destination': 'slug',
  'api::activity.activity': 'slug',
  'api::blog-category.blog-category': 'slug',
  'api::region.region': 'slug',
  'api::trip.trip': 'slug',
  'api::blog.blog': 'slug',
  'api::faq.faq': 'question',
  'api::static-page.static-page': 'slug',
};

/** Relations filled in a second pass because they point at entries of the same type. */
export const DEFERRED_RELATIONS: Record<string, string[]> = {
  'api::trip.trip': ['related_trips'],
};

const SYSTEM_FIELDS = new Set([
  'id', 'documentId', 'createdAt', 'updatedAt', 'publishedAt', 'locale', 'localizations', 'createdBy', 'updatedBy',
]);

const SEEDED = new Set<string>([...COLLECTIONS, ...SINGLES]);

function schemaOf(strapi: any, uid: string): Row {
  const model = strapi.contentTypes[uid] ?? strapi.components[uid];
  if (!model) throw new Error(`Unknown model ${uid}`);
  return model.attributes;
}

/** Relations the seed owns: owning side only, and only to types the seed also covers. */
export function seededRelations(strapi: any, uid: string): { field: string; target: string; many: boolean }[] {
  return Object.entries(schemaOf(strapi, uid))
    .filter(([, a]: [string, any]) => a.type === 'relation' && !a.mappedBy && SEEDED.has(a.target))
    .map(([field, a]: [string, any]) => ({ field, target: a.target, many: /ToMany$/.test(a.relation) }));
}

/** Populate tree: every component and dynamic-zone level, plus the key field of seeded relations. No media. */
export function buildPopulate(strapi: any, uid: string): Row {
  const out: Row = {};
  for (const [field, a] of Object.entries(schemaOf(strapi, uid)) as [string, any][]) {
    if (a.type === 'component') {
      const nested = buildPopulate(strapi, a.component);
      out[field] = Object.keys(nested).length ? { populate: nested } : true;
    } else if (a.type === 'dynamiczone') {
      out[field] = {
        on: Object.fromEntries(
          a.components.map((c: string) => {
            const nested = buildPopulate(strapi, c);
            return [c, Object.keys(nested).length ? { populate: nested } : true];
          }),
        ),
      };
    } else if (a.type === 'relation' && !a.mappedBy && SEEDED.has(a.target) && KEY_FIELD[a.target]) {
      out[field] = { fields: [KEY_FIELD[a.target]] };
    }
  }
  return out;
}

/** Strips ids, timestamps and media; turns seeded relations into natural keys. */
export function toFixture(strapi: any, uid: string, row: Row | null): Row | null {
  if (row == null) return row;
  const attrs = schemaOf(strapi, uid);
  const out: Row = {};
  for (const [field, value] of Object.entries(row)) {
    if (SYSTEM_FIELDS.has(field)) continue;
    if (field === '__component') {
      out[field] = value;
      continue;
    }
    const a = attrs[field];
    if (!a || a.type === 'media') continue;
    if (a.type === 'relation') {
      if (a.mappedBy || !SEEDED.has(a.target) || !KEY_FIELD[a.target]) continue;
      const key = KEY_FIELD[a.target];
      out[field] = Array.isArray(value) ? value.map((v: Row) => v[key]) : value ? value[key] : null;
    } else if (a.type === 'component') {
      out[field] = Array.isArray(value)
        ? value.map((v: Row) => toFixture(strapi, a.component, v))
        : toFixture(strapi, a.component, value);
    } else if (a.type === 'dynamiczone') {
      out[field] = (value ?? []).map((v: Row) => toFixture(strapi, v.__component, v));
    } else {
      out[field] = value;
    }
  }
  return out;
}

export function hasDraftAndPublish(strapi: any, uid: string): boolean {
  return Boolean(strapi.contentTypes[uid]?.options?.draftAndPublish);
}

/**
 * Waits until no database connection is in use or requested, so Strapi's background work after a save
 * (for example content-history versions) finishes before `destroy()` closes the pool. Gives up after `maxMs`.
 */
export async function drainDatabase(strapi: any, maxMs = 60000): Promise<void> {
  const pool = strapi.db?.connection?.client?.pool;
  if (!pool) return;
  const start = Date.now();
  let idleChecks = 0;
  while (Date.now() - start < maxMs) {
    const busy = pool.numUsed() + pool.numPendingAcquires() + pool.numPendingCreates();
    idleChecks = busy === 0 ? idleChecks + 1 : 0;
    if (idleChecks >= 5) return; // idle for ~1 s in a row
    await new Promise((r) => setTimeout(r, 200));
  }
}

/**
 * Starts Strapi for a script. In development it compiles the project first; in the production image
 * (NODE_ENV=production with a built `dist/`) it uses the build, since the TypeScript compiler is not installed there.
 */
export async function loadStrapi(): Promise<any> {
  const { createStrapi, compileStrapi } = requireCjs('@strapi/strapi');
  const appDir = process.cwd();
  const distDir = path.join(appDir, 'dist');
  const prebuilt = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(distDir, 'src', 'index.js'));
  return createStrapi(prebuilt ? { appDir, distDir } : await compileStrapi()).load();
}
