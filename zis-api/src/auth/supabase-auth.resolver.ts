import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { PendingLookup } from './pending-lookup.js';
import { withAuthTrace } from './auth-tracing.js';
import { measureAsync, recordDisconnectedRead } from '../http/request-performance.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminUserResolution,
  AdminUserResolver,
} from '../controllers/admin-inventory.controller.js';

const MEASURED_READ_ROUTES = new Set(['/admin/home/orders', '/admin/home/tasks',
  '/admin/notifications/unread-count', '/admin/commerce/shell-settings']);

/**
 * Resolves an authenticated active Admin from a Supabase access token.
 * The Supabase client must be created server-side and must never be exposed
 * to the browser.
 */
export function createSupabaseAuthResolver(
  supabase: SupabaseClient,
  sharePendingReads = false,
  sharePendingRoles = false,
): AdminUserResolver {
  const lookupUser = (token: string) => withAuthTrace('user', () => supabase.auth.getUser(token));
  const lookupRole = (userId: string) => withAuthTrace('role', () => supabase.from('admin_users')
    .select('admin_user_id, status, role')
    .eq('admin_user_id', userId)
    .maybeSingle().then(result => result));

  const users = new PendingLookup<Awaited<ReturnType<typeof lookupUser>>>();
  const roles = new PendingLookup<Awaited<ReturnType<typeof lookupRole>>>();
  return async function resolveAdminUserId(
    request: Request,
    isDisconnected?: () => boolean,
  ): Promise<AdminUserResolution> {
    const authorization = request.header('authorization');

    if (!authorization?.startsWith('Bearer ')) {
      return { status: 'unauthenticated' };
    }

    const accessToken = authorization.slice('Bearer '.length).trim();

    if (!accessToken) {
      return { status: 'unauthenticated' };
    }

    // Join only unfinished lookups for exact-token reads on the four measured home routes.
    // No settled value is cached, and mutations/other routes always perform independent checks.
    const measuredRead = request.method === 'GET' && MEASURED_READ_ROUTES.has(request.path);
    const key = (sharePendingReads || sharePendingRoles) && measuredRead
      ? createHash('sha256').update(accessToken).digest('hex') : undefined;

    const userLookup = sharePendingReads && key ? users.start(key, () => lookupUser(accessToken)) : undefined;
    const {
      data: { user },
      error: authError,
    } = await measureAsync(userLookup?.shared ? 'auth.user.shared' : 'auth.user',
      () => userLookup?.promise ?? lookupUser(accessToken));

    if (authError || !user) {
      return { status: 'unauthenticated' };
    }

    // Never start a second external lookup for a canceled read. No identity is returned.
    // Connected requests and all writes still check the current role.
    if (measuredRead && isDisconnected?.()) {
      recordDisconnectedRead('before-role');
      return { status: 'unauthenticated' };
    }

    const roleLookup = key ? roles.start(`${key}:${user.id}`, () => lookupRole(user.id)) : undefined;
    const { data: adminUser, error: adminError } = await measureAsync(roleLookup?.shared ? 'auth.role.shared' : 'auth.role',
      () => roleLookup?.promise ?? lookupRole(user.id));

    if (adminError || !adminUser || adminUser.status !== 'active') {
      return { status: 'forbidden' };
    }

    return { status: 'authenticated', adminUserId: adminUser.admin_user_id, role: adminUser.role };
  };
}
