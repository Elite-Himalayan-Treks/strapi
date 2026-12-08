'use strict';

/**
 * T-1.08: rename the misspelt `blog-catagory` content type to `blog-category` (and the Blog relation
 * `catagory` → `category`) without losing data.
 *
 * Strapi runs user migrations before it syncs the schema and compares the new schema with the real
 * database, so renaming the tables, columns, indexes and constraints here means the sync finds them
 * already in place and drops nothing. Stored permission names and admin layout settings are renamed
 * too, so public `find`/`findOne` and editor roles keep working.
 *
 * PostgreSQL only (the project's only database since T-1.05). No-op on a fresh database.
 */
const OLD_UID = 'api::blog-catagory.blog-catagory';
const NEW_UID = 'api::blog-category.blog-category';

const swap = (value) =>
  value
    .split(OLD_UID).join(NEW_UID)
    .split('"catagory"').join('"category"');

module.exports = {
  async up(knex) {
    if (!(await knex.schema.hasTable('blog_catagories'))) return;

    await knex.raw('ALTER TABLE blog_catagories RENAME TO blog_categories');
    for (const [from, to] of [
      ['blog_catagories_pkey', 'blog_categories_pkey'],
      ['blog_catagories_created_by_id_fk', 'blog_categories_created_by_id_fk'],
      ['blog_catagories_updated_by_id_fk', 'blog_categories_updated_by_id_fk'],
    ]) {
      await knex.raw(`ALTER TABLE blog_categories RENAME CONSTRAINT ${from} TO ${to}`);
    }
    await knex.raw('ALTER INDEX IF EXISTS blog_catagories_documents_idx RENAME TO blog_categories_documents_idx');

    if (await knex.schema.hasTable('blogs_catagory_lnk')) {
      await knex.raw('ALTER TABLE blogs_catagory_lnk RENAME TO blogs_category_lnk');
      await knex.raw('ALTER TABLE blogs_category_lnk RENAME COLUMN blog_catagory_id TO blog_category_id');
      for (const suffix of ['pkey', 'uq', 'fk', 'ifk']) {
        await knex.raw(`ALTER TABLE blogs_category_lnk RENAME CONSTRAINT blogs_catagory_lnk_${suffix} TO blogs_category_lnk_${suffix}`);
      }
      await knex.raw('ALTER INDEX IF EXISTS blogs_catagory_lnk_oifk RENAME TO blogs_category_lnk_oifk');
    }

    // Public API permissions and API-token permissions.
    for (const table of ['up_permissions', 'strapi_api_token_permissions']) {
      if (await knex.schema.hasTable(table)) {
        await knex(table)
          .where('action', 'like', `${OLD_UID}.%`)
          .update({ action: knex.raw('replace(action, ?, ?)', [OLD_UID, NEW_UID]) });
      }
    }

    // Admin role permissions: the subject, and the field list on the Blog subject.
    const adminRows = await knex('admin_permissions')
      .where('subject', OLD_UID)
      .orWhereRaw('properties::text like ?', ['%"catagory"%'])
      .select('id', 'subject', 'properties');
    for (const row of adminRows) {
      const properties = typeof row.properties === 'string' ? row.properties : JSON.stringify(row.properties);
      await knex('admin_permissions')
        .where('id', row.id)
        .update({
          subject: row.subject === OLD_UID ? NEW_UID : row.subject,
          properties: swap(properties),
        });
    }

    // Admin content-manager layout settings.
    const prefix = 'plugin_content_manager_configuration_content_types::';
    const store = await knex('strapi_core_store_settings')
      .whereIn('key', [`${prefix}${OLD_UID}`, `${prefix}api::blog.blog`])
      .select('id', 'key', 'value');
    for (const row of store) {
      await knex('strapi_core_store_settings')
        .where('id', row.id)
        .update({ key: row.key.split(OLD_UID).join(NEW_UID), value: swap(row.value) });
    }
  },
};
