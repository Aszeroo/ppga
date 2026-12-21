import 'server-only'

import { cache } from 'react'


import { createSupaSessionClient } from './sessionClient'
import { jwtSubjectFromAccessToken } from '../sessionIdentity'
import { logUpstreamError } from '../apiErrors'

/**
 * Ticket #3 profile read: the learner's own profile (or a teacher/admin's view
 * of theirs) is fetched through the Supabase Postgres with the request's
 * session JWT, so RLS (select-learner policy) is what decides whether rows
 * exist. We do NOT use the service-role key (it bypasses RLS) — the anon key
 * with the user's JWT is the authority. Missing env yields `null` (the page
 * shows not-configured).
 */
export interface ProfileRow {
  id: string
  student_id: string
  full_name: string
  role: 'learner' | 'teacher' | 'admin'
  locale: 'th' | 'en'
}

export interface ProfileState {
  status:
    | 'ok'
    | 'empty'
    | 'error'
    | 'not-configured'
    | 'unauthorized'
  detail?: string
  row?: ProfileRow
}

async function readOwnProfileUncached(): Promise<ProfileState> {
  // read-only cookie jar for server-render: the session JWT is carried in,
  // cookies are never written from a page (the shared factory — PPGA #43
  // extracted it so the hub read reuses ONE copy).
  const sup = await createSupaSessionClient()
  if (!sup)
    return { status: 'not-configured', detail: 'not-configured' }

  const { data: session } = await sup.auth.getSession()
  const uid = jwtSubjectFromAccessToken(session.session?.access_token)
  if (!uid) return { status: 'unauthorized', detail: 'unauthorized' }

  // OWN row, by the session's own user id: the `ppg_profiles_select` policy
  // lets a teacher/admin see the WHOLE table (the queue/provisioning reads),
  // so an unfiltered `limit(1)` would hand back SOMEONE ELSE's row (the
  // first by physical order — the admin) — Ticket #41 stage 1's Shell role
  // read proved this: a Teacher rendered the admin's nav. The id filter is
  // the function's OWN name: `readOwnProfile`.
  const { data, error } = await sup
    .from('ppg_profiles')
    .select('id, student_id, full_name, role, locale')
    .eq('id', uid)
    .limit(1)

  if (error) {
    logUpstreamError('profile read', error.message)
    return { status: 'error', detail: 'error' }
  }
  if (!data || data.length === 0)
    return { status: 'empty', detail: 'empty' }

  return { status: 'ok', row: data[0] as ProfileRow }
}

/** Per-request memo: the layout and the page share one profile read. */
export const readOwnProfile = cache(readOwnProfileUncached)
