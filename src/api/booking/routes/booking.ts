/**
 * booking core router — admin CRUD only (no public find/create)
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreRouter('api::booking.booking', {
  config: {
    find: { policies: ['global::booking-enabled'] },
    findOne: { policies: ['global::booking-enabled'] },
    create: { policies: ['global::booking-enabled'] },
    update: { policies: ['global::booking-enabled'] },
    delete: { policies: ['global::booking-enabled'] },
  },
  only: ['find', 'findOne', 'create', 'update', 'delete'],
});
