import type { Core } from '@strapi/strapi';
import { isBookingEnabled } from './middlewares/booking-gate';
import { planRolePermissions, PUBLIC_KILL_SWITCH_ACTIONS } from './utils/permissions-matrix';
import { INDEXES, createIndexSql, missingIndexes } from './utils/db-indexes';

type CmSettingsPatch = {
  mainField: string;
  defaultSortBy: string;
  defaultSortOrder: 'ASC' | 'DESC';
  nonSortableFields?: string[];
};

/**
 * Content Manager crashes when defaultSortBy / list sorting uses a relation
 * (Strapi parses `trip:ASC` incorrectly → "Attribute asc not found").
 * Keep scalar mainField + defaultSortBy for the affected types.
 */
const CONTENT_MANAGER_FIXES: Record<string, CmSettingsPatch> = {
  'api::inquiry.inquiry': {
    mainField: 'name',
    defaultSortBy: 'name',
    defaultSortOrder: 'ASC',
    nonSortableFields: ['trip'],
  },
  'api::fixed-departure.fixed-departure': {
    mainField: 'start_date',
    defaultSortBy: 'start_date',
    defaultSortOrder: 'ASC',
    nonSortableFields: ['trip'],
  },
  'api::booking.booking': {
    mainField: 'invoice_no',
    defaultSortBy: 'invoice_no',
    defaultSortOrder: 'DESC',
    nonSortableFields: ['trip', 'departure', 'payments'],
  },
  'api::payment.payment': {
    mainField: 'gateway_invoice_no',
    defaultSortBy: 'gateway_invoice_no',
    defaultSortOrder: 'DESC',
    nonSortableFields: ['booking'],
  },
  'api::newsletter.newsletter': {
    mainField: 'email',
    defaultSortBy: 'email',
    defaultSortOrder: 'ASC',
  },
  'api::office.office': {
    mainField: 'city',
    defaultSortBy: 'city',
    defaultSortOrder: 'ASC',
  },
  'api::review.review': {
    mainField: 'reviewer_name',
    defaultSortBy: 'reviewer_name',
    defaultSortOrder: 'ASC',
  },
};

async function ensureContentManagerConfigs(strapi: Core.Strapi) {
  const store = strapi.store({ type: 'plugin', name: 'content_manager' });

  for (const [uid, patch] of Object.entries(CONTENT_MANAGER_FIXES)) {
    const key = `configuration_content_types::${uid}`;
    const current = (await store.get({ key })) as Record<string, unknown> | null;
    if (!current || typeof current !== 'object') {
      continue;
    }

    const settings = {
      ...((current.settings as Record<string, unknown>) || {}),
      mainField: patch.mainField,
      defaultSortBy: patch.defaultSortBy,
      defaultSortOrder: patch.defaultSortOrder,
    };

    const metadatas = {
      ...((current.metadatas as Record<string, Record<string, unknown>>) || {}),
    };

    for (const field of patch.nonSortableFields || []) {
      const meta = metadatas[field] || {};
      const list = {
        ...((meta.list as Record<string, unknown>) || {}),
        sortable: false,
        searchable: false,
      };
      metadatas[field] = { ...meta, list };
    }

    const next = { ...current, settings, metadatas };
    const changed = JSON.stringify(current) !== JSON.stringify(next);
    if (changed) {
      await store.set({ key, value: next });
      strapi.log.info(`[bootstrap] Fixed Content Manager config for ${uid}`);
    }
  }
}

/**
 * Applies the role permission matrix (src/utils/permissions-matrix.ts) to the Public and Authenticated
 * roles: grants what is missing and revokes anything not listed (security.md, strapi.md, T-1.11).
 */
async function syncRolePermissions(strapi: Core.Strapi) {
  const roleQuery = strapi.query('plugin::users-permissions.role');
  const permissionQuery = strapi.query('plugin::users-permissions.permission');
  const flags = strapi.store({ type: 'core', name: 'elite-bootstrap' });
  const grantedFlags = new Set<string>();
  for (const { flagKey } of PUBLIC_KILL_SWITCH_ACTIONS) {
    if (await flags.get({ key: flagKey })) grantedFlags.add(flagKey);
  }

  for (const type of ['public', 'authenticated'] as const) {
    const role = await roleQuery.findOne({ where: { type } });
    if (!role) {
      strapi.log.warn(`[permissions] Role "${type}" not found; its permissions were not checked`);
      continue;
    }
    const existing = (await permissionQuery.findMany({ where: { role: role.id } })) as { id: number; action: string }[];
    const plan = planRolePermissions(type, existing, { bookingEnabled: isBookingEnabled(), grantedFlags });

    // Grants first: if the DB drops mid-way, the role is never left with fewer permissions than the site needs.
    for (const action of plan.grant) {
      await permissionQuery.create({ data: { action, role: role.id } });
      strapi.log.info(`[permissions] Granted ${type}: ${action}`);
    }
    for (const perm of plan.revoke) {
      await permissionQuery.delete({ where: { id: perm.id } });
      strapi.log.info(`[permissions] Revoked ${type}: ${perm.action}`);
    }
    for (const key of plan.markFlags) await flags.set({ key, value: true });
  }
}

/** Public self-registration is off: no feature needs user accounts (A-007). */
async function ensureRegistrationDisabled(strapi: Core.Strapi) {
  if (process.env.NODE_ENV === 'production' && !process.env.INTERNAL_PROXY_SECRET) {
    strapi.log.warn(
      '[security] INTERNAL_PROXY_SECRET is not set: inquiries and bookings sent through the website share one rate-limit bucket. Set the same value in the backend and frontend env.',
    );
  }

  const store = strapi.store({ type: 'plugin', name: 'users-permissions' });
  const advanced = ((await store.get({ key: 'advanced' })) || {}) as Record<string, unknown>;
  if (advanced.allow_register !== false) {
    await store.set({ key: 'advanced', value: { ...advanced, allow_register: false } });
    strapi.log.info('[bootstrap] Disabled public user registration');
  }
}

/** Creates the indexes in src/utils/db-indexes.ts that are missing (fresh databases, T-1.13). Two catalog queries when nothing is missing. */
async function ensureIndexes(strapi: Core.Strapi) {
  const knex = strapi.db.connection;
  const tables = [...new Set(INDEXES.map((i) => i.table))];
  const [indexRows, columnRows] = await Promise.all([
    knex('pg_indexes').select('indexname').whereIn('tablename', tables).andWhereRaw('schemaname = current_schema()'),
    knex('information_schema.columns')
      .select('table_name', 'column_name')
      .whereIn('table_name', tables)
      .andWhereRaw('table_schema = current_schema()'),
  ]);
  const missing = missingIndexes(
    new Set(indexRows.map((r: { indexname: string }) => r.indexname)),
    new Set(columnRows.map((r: { table_name: string; column_name: string }) => `${r.table_name}.${r.column_name}`)),
  );
  for (const spec of missing) {
    await knex.raw(createIndexSql(spec));
    strapi.log.info(`[bootstrap] Created index ${spec.name}`);
  }
}

export default {
  register(/* { strapi }: { strapi: Core.Strapi } */) {},

  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    await ensureIndexes(strapi);
    await ensureContentManagerConfigs(strapi);
    await syncRolePermissions(strapi);
    await ensureRegistrationDisabled(strapi);
  },
};
