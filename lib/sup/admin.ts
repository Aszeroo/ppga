import 'server-only'

import { cookies } from 'next/headers'

import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'

import { logUpstreamError } from '../apiErrors'

import {
  collectAllUserPages,
  UUID_RE,
  type AdminUserRow,
  type AdminUsersPageResult,
} from '../admin/users'

/**
 * Ticket #6 admin console server module: the users list, the role-change RPC
 * and the audit read all run here. The browser never reaches the service-role
 * key; every call carries the request's user JWT so the DATABASE's RLS + the
 * function's own gate decide — a teacher/learner smuggles the call as
 * `permission_denied`, never a roster they did not get. Missing environment
 * yields `not-configured` so the console shows the state, never crashes.
 */
const ppg_roleSchema = z.enum(['learner', 'teacher', 'admin'])

// PPGA #18 (finding #6, third site): the last uuid group was `{32}` here too —
// NO real uuid has 32 trailing hex digits, so EVERY admin console submit
// (consent / role / override) died at this schema with a zod `Invalid string`
// detail while the seam tests (RPC-direct, never through this route) stayed
// green. The standard 8-4-4-4-12 shape; the RPC's cast stays the authority.
export const uuidSchema = z.string().regex(UUID_RE)

export const roleChangeFormSchema = z
  .object({
    target_id: uuidSchema,
    new_role: ppg_roleSchema,
  })
  .strict()

export const usersPageSchema = z
  .object({
    page: z.number().int().min(0).default(0),
  })
  .strict()

export interface UsersState {
  status:
    | 'ok'
    | 'empty'
    | 'error'
    | 'denied'
    | 'not-configured'
    | 'unauthorized'
  detail?: string
  rows?: AdminUserRow[]
}

export interface RoleChangeResult {
  ok: boolean
  detail?: string
}

export interface AuditState {
  status:
    | 'ok'
    | 'empty'
    | 'error'
    | 'denied'
    | 'not-configured'
    | 'unauthorized'
  detail?: string
  events?: Array<{
    id: string
    actor_id: string | null
    action: string
    target_type: string
    target_id: string
    details: Record<string, string>
    created_at: string
  }>
}

/**
 * The session client factory for an admin-gated call. The user's JWT (from
 * the request's cookie jar) is the only authority; we do NOT use the
 * service-role key (it bypasses RLS). Missing env yields `null` so the
 * caller shows "not-configured" instead of crashing. The jar is resolved
 * before the (sync) storage callback is built (`next/headers` is async).
 */
async function createSupaSessionClient() {
  const url = process.env.NEXT_PUBLIC_SUP_URL
  const anonKey = process.env.NEXT_PUBLIC_SUP_ANON_KEY
  if (!url || !anonKey) return null

  const jar = await cookies()
  return createClient(url, anonKey, {
    auth: {
      storageKey: 'ppga_session',
      autoRefreshToken: false,
      storage: {
        isServer: true as const,
        getItem: (key: string) => jar.get(key)?.value ?? null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    },
  })
}

/** The admin-only user-list RPC — page-20, ordered by student_id. */
// fallow-ignore-next-line complexity
export async function listUsersViaRpc(page: number): Promise<UsersState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  // The function's gate + profiles' RLS speak; a teacher/learner caller
  // reaches PostgREST as `permission_denied` (SQLSTATE family).
  const { data, error } = await sup.rpc(
    'ppg_admin_users_list',
    { p_page: page } as never,
  )

  if (error) {
    logUpstreamError('admin users list', error.message)
    if (error.message.toLowerCase().includes('permission_denied'))
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  if (!data || data.length === 0) return { status: 'empty', detail: 'empty' }
  return { status: 'ok', rows: data as AdminUserRow[] }
}

/**
 * ADMIN-02: read EVERY page of `ppg_admin_users_list` through the existing
 * page-20 RPC until a short/empty page. The console table used to call page 0
 * only, silently hiding profiles past the first 20; this loop keeps the
 * database gate/RPC authority unchanged while making every profile reachable.
 */
// fallow-ignore-next-line complexity
export async function listUsersViaRpcAll(): Promise<UsersState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  const fetchPage = async (page: number): Promise<AdminUsersPageResult> => {
    const { data, error } = await sup.rpc(
      'ppg_admin_users_list',
      { p_page: page } as never,
    )
    if (error) {
      logUpstreamError('admin users list all', error.message)
      if (error.message.toLowerCase().includes('permission_denied'))
        return { status: 'denied', detail: 'forbidden' }
      return { status: 'error', detail: 'error' }
    }
    if (!data || data.length === 0) return { status: 'empty', detail: 'empty' }
    return { status: 'ok', rows: data as AdminUserRow[] }
  }

  return collectAllUserPages(fetchPage)
}

/** The admin-only role-change RPC — one call, one UPDATE + one audit INSERT. */
// fallow-ignore-next-line complexity
export async function changeRoleViaRpc(
  targetId: string,
  newRole: 'learner' | 'teacher' | 'admin',
): Promise<RoleChangeResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  const { error } = await sup.rpc(
    'ppg_change_role',
    {
      p_new_role: newRole,
      p_target_id: targetId,
    } as never,
  )

  if (error) {
    logUpstreamError('admin change role', error.message)
    const m = error.message.toLowerCase()
    if (m.includes('permission_denied')) return { ok: false, detail: 'forbidden' }
    if (m.includes('self_change_denied')) return { ok: false, detail: 'self_change_denied' }
    if (m.includes('target_missing')) return { ok: false, detail: 'not_found' }
    return { ok: false, detail: 'error' }
  }
  return { ok: true, detail: 'ok' }
}

/** The admin-only audit read — latest first; the table's own no UPDATE/DELETE
 * policies make it append-only, the function's gate denies a teacher/learner. */
// fallow-ignore-next-line complexity
export async function readAuditViaTable(
  limit: number = 50,
): Promise<AuditState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { status: 'unauthorized', detail: 'unauthorized' }

  // The function's gate + the table's own policies speak; a teacher/learner
  // caller reaches PostgREST as `permission_denied` (SQLSTATE family).
  const { data, error } = await sup.rpc(
    'ppg_admin_audit_list',
    { p_limit: limit } as never,
  )

  if (error) {
    logUpstreamError('admin audit list', error.message)
    if (error.message.toLowerCase().includes('permission_denied'))
      return { status: 'denied', detail: 'forbidden' }
    return { status: 'error', detail: 'error' }
  }

  if (!data || data.length === 0)
    return { status: 'empty', detail: 'empty' }

  return { status: 'ok', events: data as AuditState['events'] }
}

/** The admin-only consent RPC — one call, one UPDATE + exactly one audit
 * INSERT (action `consent`, details old/new consent). The function's gate
 * reads the request's JWT so a learner/teacher smuggle the call as
 * `permission_denied`, never a silently-0-row UPDATE of someone else's
 * consent flag. */
// fallow-ignore-next-line complexity
export async function setConsentViaRpc(
  targetId: string,
  consent: boolean,
): Promise<RoleChangeResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  const { error } = await sup.rpc(
    'ppg_set_consent',
    {
      p_target_id: targetId,
      p_consent: consent,
    } as never,
  )

  if (error) {
    logUpstreamError('admin set consent', error.message)
    const m = error.message.toLowerCase()
    if (m.includes('permission_denied')) return { ok: false, detail: 'forbidden' }
    if (m.includes('target_missing')) return { ok: false, detail: 'not_found' }
    return { ok: false, detail: 'error' }
  }
  return { ok: true, detail: 'ok' }
}

/** The admin-only unlock-override RPC — one call, one UPDATE + exactly one
 * audit INSERT (action `prettest_unlock_override`, details old/new
 * override). Every override is audited (ADR-0002). The gate function
 * speaks the new flag; the learner may now read gated content at the RLS
 * level (the placeholder's own policy). */
// fallow-ignore-next-line complexity
export async function unlockOverrideViaRpc(
  targetId: string,
): Promise<RoleChangeResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  const { error } = await sup.rpc(
    'ppg_prettest_unlock_override',
    { p_target_id: targetId } as never,
  )

  if (error) {
    logUpstreamError('admin unlock override', error.message)
    const m = error.message.toLowerCase()
    if (m.includes('permission_denied')) return { ok: false, detail: 'forbidden' }
    if (m.includes('target_missing')) return { ok: false, detail: 'not_found' }
    return { ok: false, detail: 'error' }
  }
  return { ok: true, detail: 'ok' }
}
