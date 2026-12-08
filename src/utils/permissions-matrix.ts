/**
 * Role permission matrix (T-1.11, docs/PERMISSIONS.md in the frontend repo).
 *
 * This file is the source of truth for what the Public and Authenticated roles of the
 * users-permissions plugin may do. Bootstrap applies it on every start: missing actions are
 * granted and any action not listed here is revoked, so a permission ticked by hand in the
 * admin panel does not survive a restart. Change access here, not in the admin panel.
 */

/** Read-only content the website fetches. Draft & publish types only ever return published entries. */
export const PUBLIC_READ_ACTIONS: readonly string[] = [
  ...collection('about', ['find']),
  ...collection('activity', ['find', 'findOne']),
  ...collection('blog', ['find', 'findOne']),
  ...collection('blog-category', ['find', 'findOne']),
  ...collection('company', ['find']),
  ...collection('destination', ['find', 'findOne']),
  ...collection('faq', ['find', 'findOne']),
  ...collection('fixed-departure', ['find', 'findOne']),
  ...collection('footer', ['find']),
  ...collection('header', ['find']),
  ...collection('homepage', ['find']),
  ...collection('office', ['find', 'findOne']),
  ...collection('partner', ['find', 'findOne']),
  ...collection('region', ['find', 'findOne']),
  ...collection('review', ['find', 'findOne']),
  ...collection('site-setting', ['find']),
  ...collection('static-page', ['find', 'findOne']),
  ...collection('team-member', ['find', 'findOne']),
  ...collection('trip', ['find', 'findOne']),
  ...collection('video-review', ['find', 'findOne']),
];

/**
 * Public writes that an admin may switch off (for example during a spam wave). They are granted once,
 * recorded under `flagKey`, and never re-granted by a restart. They are still allowed, so not revoked.
 */
export const PUBLIC_KILL_SWITCH_ACTIONS: readonly { action: string; flagKey: string }[] = [
  { action: 'api::inquiry.inquiry.create', flagKey: 'inquiry_create_granted' },
];

/** Booking endpoints. Granted to Public only while BOOKING_ENABLED is on (agent.md 1.4). */
export const PUBLIC_BOOKING_ACTIONS: readonly string[] = [
  'api::booking.booking.checkout',
  'api::booking.booking.status',
  'api::booking.booking.confirmPayment',
  'api::booking.booking.payBalance',
];

/** Self-service actions of a signed-in user. The site has no user accounts and registration is off. */
export const AUTHENTICATED_ACTIONS: readonly string[] = [
  'plugin::users-permissions.auth.changePassword',
  'plugin::users-permissions.auth.getSessions',
  'plugin::users-permissions.auth.logout',
  'plugin::users-permissions.auth.revokeSession',
  'plugin::users-permissions.user.me',
];

function collection(name: string, actions: string[]): string[] {
  return actions.map((a) => `api::${name}.${name}.${a}`);
}

export type RoleType = 'public' | 'authenticated';

export type PermissionPlan = {
  /** Actions to create now. */
  grant: string[];
  /** Existing permission rows to delete. */
  revoke: { id: number; action: string }[];
  /** Kill-switch flags to record as granted. */
  markFlags: string[];
};

/**
 * Pure diff between the matrix and the role's current permission rows.
 * `grantedFlags` holds the kill-switch flag keys already recorded as granted.
 */
export function planRolePermissions(
  role: RoleType,
  existing: readonly { id: number; action: string }[],
  opts: { bookingEnabled: boolean; grantedFlags: ReadonlySet<string> },
): PermissionPlan {
  const enforced = new Set<string>(
    role === 'public'
      ? [...PUBLIC_READ_ACTIONS, ...(opts.bookingEnabled ? PUBLIC_BOOKING_ACTIONS : [])]
      : AUTHENTICATED_ACTIONS,
  );
  const killSwitch = role === 'public' ? PUBLIC_KILL_SWITCH_ACTIONS : [];
  const allowed = new Set<string>([...enforced, ...killSwitch.map((k) => k.action)]);

  const have = new Set(existing.map((p) => p.action));
  const grant = [...enforced].filter((a) => !have.has(a));
  const markFlags: string[] = [];
  for (const { action, flagKey } of killSwitch) {
    if (opts.grantedFlags.has(flagKey)) continue;
    if (!have.has(action)) grant.push(action);
    markFlags.push(flagKey);
  }

  const seen = new Set<string>();
  const revoke: { id: number; action: string }[] = [];
  for (const perm of existing) {
    // Duplicate rows for one action are removed too, keeping the first.
    if (!allowed.has(perm.action) || seen.has(perm.action)) revoke.push(perm);
    seen.add(perm.action);
  }

  return { grant, revoke, markFlags };
}
