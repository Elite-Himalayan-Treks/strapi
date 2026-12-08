import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planRolePermissions,
  PUBLIC_READ_ACTIONS,
  PUBLIC_BOOKING_ACTIONS,
  AUTHENTICATED_ACTIONS,
} from './permissions-matrix.ts';

const rows = (actions: string[]) => actions.map((action, i) => ({ id: i + 1, action }));
const noFlags = new Set<string>();
const inquiryFlag = new Set(['inquiry_create_granted']);

test('fresh public role gets reads plus inquiry create, and the flag is recorded', () => {
  const plan = planRolePermissions('public', [], { bookingEnabled: false, grantedFlags: noFlags });
  assert.deepEqual(new Set(plan.grant), new Set([...PUBLIC_READ_ACTIONS, 'api::inquiry.inquiry.create']));
  assert.deepEqual(plan.revoke, []);
  assert.deepEqual(plan.markFlags, ['inquiry_create_granted']);
});

test('public role in the matrix state needs no change', () => {
  const plan = planRolePermissions('public', rows([...PUBLIC_READ_ACTIONS, 'api::inquiry.inquiry.create']), {
    bookingEnabled: false,
    grantedFlags: inquiryFlag,
  });
  assert.deepEqual(plan, { grant: [], revoke: [], markFlags: [] });
});

test('inquiry create removed by an admin is not re-granted once the flag is set', () => {
  const plan = planRolePermissions('public', rows([...PUBLIC_READ_ACTIONS]), {
    bookingEnabled: false,
    grantedFlags: inquiryFlag,
  });
  assert.deepEqual(plan.grant, []);
});

test('unlisted public actions are revoked: newsletter, global, account actions, inquiry reads', () => {
  const extras = [
    'api::newsletter.newsletter.create',
    'api::global.global.find',
    'plugin::users-permissions.auth.forgotPassword',
    'plugin::users-permissions.auth.register',
    'api::inquiry.inquiry.find',
    'plugin::upload.content-api.upload',
  ];
  const plan = planRolePermissions('public', rows([...PUBLIC_READ_ACTIONS, ...extras]), {
    bookingEnabled: false,
    grantedFlags: inquiryFlag,
  });
  assert.deepEqual(plan.revoke.map((p) => p.action).sort(), [...extras].sort());
});

test('booking actions are granted only while booking is enabled, and revoked when it is off', () => {
  const on = planRolePermissions('public', rows([...PUBLIC_READ_ACTIONS]), { bookingEnabled: true, grantedFlags: inquiryFlag });
  assert.deepEqual(on.grant, [...PUBLIC_BOOKING_ACTIONS]);
  const off = planRolePermissions('public', rows([...PUBLIC_READ_ACTIONS, ...PUBLIC_BOOKING_ACTIONS, 'api::payment.payment.find']), {
    bookingEnabled: false,
    grantedFlags: inquiryFlag,
  });
  assert.deepEqual(off.revoke.map((p) => p.action).sort(), [...PUBLIC_BOOKING_ACTIONS, 'api::payment.payment.find'].sort());
});

test('authenticated role keeps only self-service actions and no content access', () => {
  const plan = planRolePermissions('authenticated', rows([...AUTHENTICATED_ACTIONS, 'api::trip.trip.create']), {
    bookingEnabled: true,
    grantedFlags: noFlags,
  });
  assert.deepEqual(plan.grant, []);
  assert.deepEqual(plan.revoke.map((p) => p.action), ['api::trip.trip.create']);
  assert.deepEqual(plan.markFlags, []);
});

test('duplicate rows for the same action are reduced to one', () => {
  const existing = [...rows([...PUBLIC_READ_ACTIONS]), { id: 999, action: 'api::trip.trip.find' }];
  const plan = planRolePermissions('public', existing, { bookingEnabled: false, grantedFlags: inquiryFlag });
  assert.deepEqual(plan.revoke, [{ id: 999, action: 'api::trip.trip.find' }]);
});

test('flag unset but inquiry create already present: flag is recorded, no second row', () => {
  const plan = planRolePermissions('public', rows([...PUBLIC_READ_ACTIONS, 'api::inquiry.inquiry.create']), {
    bookingEnabled: false,
    grantedFlags: noFlags,
  });
  assert.deepEqual(plan.grant, []);
  assert.deepEqual(plan.markFlags, ['inquiry_create_granted']);
});

test('duplicate inquiry create rows are reduced to one and the action is kept', () => {
  const existing = [...rows([...PUBLIC_READ_ACTIONS, 'api::inquiry.inquiry.create']), { id: 500, action: 'api::inquiry.inquiry.create' }];
  const plan = planRolePermissions('public', existing, { bookingEnabled: false, grantedFlags: inquiryFlag });
  assert.deepEqual(plan.revoke, [{ id: 500, action: 'api::inquiry.inquiry.create' }]);
  assert.deepEqual(plan.grant, []);
});
