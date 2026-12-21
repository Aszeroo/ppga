import 'server-only'

import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { z } from 'zod'

import { jwtSubjectFromAccessToken } from '../sessionIdentity'
import { logUpstreamError } from '../apiErrors'

import {
  fullNameSchema,
  genTempPassword,
  parseRoster,
  provisionLineSchema,
  syntheticEmail,
  studentIdSchema,
  type ProvisionLine,
  type ProvisionLineStatus,
} from '../provision/roster'

// Re-export the pure logic so the route's/page's imports stay one module (the
// guard's boundary is ours, the logic's tests run in jsdom).
export {
  genTempPassword,
  parseRoster,
  provisionLineSchema,
  syntheticEmail,
}
export type { ProvisionLine, ProvisionLineStatus }

/**
 * Ticket #7 provisioning server module: the roster paste + the single-add
 * fallback and the one-time temp password + the provision-audit RPC all run
 * here. The #6 pattern stays for the DB path: the finalize call carries the
 * request's user JWT so the function's own gate (admin/teacher) + the audit
 * table's INSERT policy decide — a learner smuggles the POST as
 * `permission_denied`, never a roster they did not get.
 *
 * The LEGIT service-role use: the Supabase Auth ADMIN API (`createUser`) can
 * only be reached with the SERVICE-ROLE key, and only server-side — this
 * module is that single legitimate place; every DB read/write still rides the
 * user JWT + RLS (no service-role). Missing environment yields `null` so the
 * provisioning page can show "not-configured" instead of crashing.
 *
 * The pure roster/password/synthetic-email logic lives in `lib/provision/roster
 * .ts` (outside this guard so the unit tests can import it verbatim — Vitest's
 * jsdom env makes `server-only` throw for every import); we re-export it so
 * the route's imports stay one module.
 */

export const rosterFormSchema = z
  .object({
    roster: z.string().max(4096 * 2), // a 30-line paste (or a larger class list) stays under the body cap
  })
  .strict()

export const singleFormSchema = z
  .object({
    student_id: studentIdSchema,
    full_name: fullNameSchema,
  })
  .strict()

export interface ProvisionState {
  status:
    | 'ok'
    | 'empty'
    | 'error'
    | 'denied'
    | 'unauthorized'
    | 'not-configured'
  detail?: string
  lines?: ProvisionLine[]
}

/** The service-role client — the LEGIT service-role use, server-only (this
 * module carries `import 'server-only'`). It bypasses RLS for the Auth admin
 * API only (`createUser`) + for the finalize's own UPDATE of `auth.users.role`
 * (a later step) — every DB read/write still rides the user JWT. Missing env
 * yields `null` so the page can show "not-configured". */
export function createSupaServiceClient() {
  const url = process.env.SUP_URL ?? process.env.NEXT_PUBLIC_SUP_URL
  const key = process.env.SUP_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createClient(url, key, {
    // The admin API never lands a session token in the browser (there is no
    // user here to hold a cookie — `createUser` returns the created user
    // object, not a sign-in session).
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** The Supa Auth admin API's `createUser` — the ONE legitimate service-role
 * use (server-side only, the browser never sees this module or the key). The
 * attributes land as: a synthetic email (the #3 handle scheme), a
 * one-time temp password, the `user_metadata` that seeds the profile trigger
 * (student_id + full_name + role + `must_change_password` true — the flag the
 * migration's ALTER + trigger re-write carry), `email_confirm: true` (no
 * email to confirm; the account must sign in immediately). The created
 * account's `role` claim is still gotrue's default (`authenticated`) until
 * the finalize RPC below rewrites it to `learner`. */
export async function createUserViaAdminApi(
  studentId: string,
  fullName: string,
  tempPassword: string,
): Promise<{ ok: boolean; detail?: string; id?: string }> {
  const sup = createSupaServiceClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data, error } = await sup.auth.admin.createUser({
    email: syntheticEmail(studentId),
    password: tempPassword,
    email_confirm: true,
    user_metadata: {
      student_id: studentId,
      full_name: fullName,
      role: 'learner',
      must_change_password: true,
    },
  })

  if (error) {
    logUpstreamError('provision create user', error.message)
    return { ok: false, detail: 'error' }
  }
  if (!data || !data.user?.id) {
    logUpstreamError('provision create user', 'create user response missing id')
    return { ok: false, detail: 'error' }
  }
  return { ok: true, detail: 'ok', id: data.user.id }
}

/** The session client factory for the finalize's DB path: the user's JWT
 * (from the request's cookie jar) is the only authority — we do NOT carry the
 * service-role key for the audit RPC; the function's own gate + the audit
 * table's INSERT policy speak. Missing env yields `null`. */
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

/** The provision-audit RPC (#7's migration): one call — one UPDATE of the
 * created account's role claim + exactly one audit INSERT. The gate reads the
 * request's JWT (admin OR teacher); a learner smuggles the call as
 * `permission_denied`, never a silently-0-row finalize. */
export async function provisionFinalizeViaRpc(
  targetId: string | null,
  studentId: string,
  fullName: string,
  lineResult: ProvisionLine['result'],
): Promise<{ ok: boolean; detail?: string }> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session || !session.session) return { ok: false, detail: 'unauthorized' }

  const { error } = await sup.rpc(
    'ppg_provision_finalize',
    {
      // Phase 1 ADMIN-05: rejected lines (malformed/duplicate/create-failed)
      // MUST send JSON `null`, not `undefined` (which drops the named arg and
      // makes PostgREST reject the call shape before the audit INSERT can run).
      p_target_id: targetId,
      p_student_id: studentId,
      p_full_name: fullName,
      p_line_result: lineResult,
    } as never,
  )

  if (error) {
    logUpstreamError('provision finalize', error.message)
    if (error.message.toLowerCase().includes('permission_denied'))
      return { ok: false, detail: 'forbidden' }
    return { ok: false, detail: 'error' }
  }
  return { ok: true, detail: 'ok' }
}

/** The caller's role from the request's profile (the single source of truth;
 * the JWT role claim is only a token-level mirror and can be stale after a
 * role change). A revoked session reads no own row under RLS and is denied
 * before ANY create; learner: `denied`; admin/teacher: `ok`; no session:
 * `unauthorized`; no env: `not-configured`. */
export async function provisionGate(): Promise<{
  kind: 'ok' | 'denied' | 'unauthorized' | 'not-configured'
  role?: 'admin' | 'teacher'
}> {
  if (!createSupaServiceClient()) return { kind: 'not-configured' }
  const sup = await createSupaSessionClient()
  if (!sup) return { kind: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  const userId = jwtSubjectFromAccessToken(session?.session?.access_token)
  if (!userId) return { kind: 'unauthorized' }

  const { data, error } = await sup
    .from('ppg_profiles')
    .select('role')
    .eq('id', userId)
    .limit(1)

  if (error) logUpstreamError('provision gate profile read', error.message)
  if (error || !data || data.length === 0) return { kind: 'denied' }
  const role = data[0].role as string | undefined
  if (role === 'admin' || role === 'teacher') return { kind: 'ok', role }
  return { kind: 'denied' }
}

/** The caller's roster check against the existing accounts: the profiles
 * table read under the CALLER's JWT — the teacher/admin sees every row (the
 * #3 select policy), so a handle that already has a profile row is an
 * `duplicate` line; the learner caller's read filters to their own row (and
 * the gate above denied them BEFORE the create path anyway). */
export async function existingHandles(): Promise<string[]> {
  const sup = await createSupaSessionClient()
  if (!sup) return []

  const { data, error } = await sup.from('ppg_profiles').select('student_id').limit(1000)
  if (error) {
    logUpstreamError('provision existing handles', error.message)
    return []
  }
  return (data ?? []).map((row: { student_id?: string }) => row.student_id).filter((x) => x != null) as string[]
}
