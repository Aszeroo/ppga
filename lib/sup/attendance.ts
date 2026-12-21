import 'server-only'

import { createSupaSessionClient } from './sessionClient'
import { logUpstreamError } from '../apiErrors'

import {
  ATTENDANCE_AWARD_EVENT_TYPES,
  attendanceErrorFromMessage,
  withAttendanceAwards,
  type AttendanceErrorCode,
  type AttendanceLedgerAwardRow,
  type AttendanceOverview,
  type AttendanceSessionRow,
} from '../attendance'

/**
 * PPGA #141 attendance server module.
 *
 * Every call carries the caller's session JWT (anon key + RLS/the RPC gates),
 * never the service role. The write RPCs re-check the caller's role at the
 * database; the route's `staffGate` is the same check one layer earlier. The
 * page/route never trusts a client-supplied role.
 */

export interface AttendanceReadState {
  status: 'ok' | 'empty' | 'denied' | 'unauthorized' | 'not-configured' | 'error'
  detail?: string
  sessions: AttendanceSessionRow[]
}

export async function readAttendanceOverview(): Promise<AttendanceReadState> {
  const sup = await createSupaSessionClient()
  if (!sup) return { status: 'not-configured', detail: 'not-configured', sessions: [] }

  const { data: session } = await sup.auth.getSession()
  if (!session?.session) return { status: 'unauthorized', detail: 'unauthorized', sessions: [] }

  const { data, error } = await sup.rpc('ppg_attendance_overview', {} as never)
  if (error) {
    logUpstreamError('attendance overview', error.message)
    const message = error.message.toLowerCase()
    if (message.includes('permission_denied') || message.includes('violates row-level security')) {
      return { status: 'denied', detail: 'denied', sessions: [] }
    }
    return { status: 'error', detail: 'error', sessions: [] }
  }

  const payload = (data ?? {}) as AttendanceOverview
  let sessions = Array.isArray(payload.sessions) ? payload.sessions : []
  if (sessions.length === 0) return { status: 'empty', sessions: [] }

  // The ledger rows are the append-only award history. The overview RPC
  // returns the current editable records only, so attach the awards here for
  // the accurate preview (already-earned XP stays counted after an edit).
  // Page through the ledger so a long term (many sessions x learners) never
  // silently truncates at PostgREST's default row cap.
  const sessionIds = sessions.map((entry) => entry.id)
  const ledger: AttendanceLedgerAwardRow[] = []
  const pageSize = 1000
  for (let from = 0; ; from += pageSize) {
    const { data, error: ledgerError } = await sup
      .from('ppg_xp_ledger')
      .select('learner_id, event_type, event_ref, amount')
      .in('event_ref', sessionIds)
      .in('event_type', [...ATTENDANCE_AWARD_EVENT_TYPES])
      .order('event_ref', { ascending: true })
      .order('learner_id', { ascending: true })
      .order('event_type', { ascending: true })
      .range(from, from + pageSize - 1)
    if (ledgerError) {
      logUpstreamError('attendance ledger read', ledgerError.message)
      return { status: 'error', detail: 'error', sessions }
    }
    const page = (data ?? []) as AttendanceLedgerAwardRow[]
    ledger.push(...page)
    if (page.length < pageSize) break
  }

  sessions = withAttendanceAwards(sessions, ledger)
  return { status: 'ok', sessions }
}

export interface AttendanceMutationResult {
  ok: boolean
  status?: number
  code?: AttendanceErrorCode
  detail?: string
  session_id?: string
  saved?: number
  present?: number
  early?: number
  early_submission?: number
  behavior_points?: number
  xp_total?: number
  awarded?: { present: number; early: number; early_submission: number; behavior: number }
}

export async function createAttendanceSession(input: {
  session_date: string
  module_key: string
  label_th?: string
  label_en?: string
}): Promise<AttendanceMutationResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, status: 503, code: 'not_configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session?.session) return { ok: false, status: 401, code: 'unauthorized' }

  const { data, error } = await sup.rpc(
    'ppg_create_attendance_session',
    {
      p_session_date: input.session_date,
      p_module_key: input.module_key,
      p_label_th: input.label_th ?? null,
      p_label_en: input.label_en ?? null,
    } as never,
  )

  if (error) return mutationError(error.message)

  const payload = (data ?? {}) as { session_id?: string }
  return { ok: payload.session_id != null, session_id: payload.session_id }
}

export async function saveAttendance(input: {
  session_id: string
  rows: Array<{
    learner_id: string
    present: boolean
    early_bird: boolean
    early_submission: boolean
    behavior_points: number
  }>
}): Promise<AttendanceMutationResult> {
  const sup = await createSupaSessionClient()
  if (!sup) return { ok: false, status: 503, code: 'not_configured' }

  const { data: session } = await sup.auth.getSession()
  if (!session?.session) return { ok: false, status: 401, code: 'unauthorized' }

  const { data, error } = await sup.rpc(
    'ppg_save_attendance',
    { p_session_id: input.session_id, p_rows: input.rows } as never,
  )

  if (error) return mutationError(error.message)

  const payload = (data ?? {}) as AttendanceMutationResult
  if (payload.ok !== true) {
    logUpstreamError('attendance mutation', 'save returned a non-ok payload')
    return { ok: false, status: 500, code: 'server_error' }
  }
  return { ...payload, ok: true }
}

function mutationError(message: string): AttendanceMutationResult {
  logUpstreamError('attendance mutation', message)
  const parsed = attendanceErrorFromMessage(message)
  return {
    ok: false,
    status: parsed.status,
    code: parsed.code,
    // The raw diagnostic stays in the server log; the route sends Thai copy.
    detail: parsed.code,
  }
}
