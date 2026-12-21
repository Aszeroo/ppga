import './zodSafe'
import { z } from 'zod'

/**
 * PPGA #141 teacher attendance & behaviour: pure logic.
 *
 * This module is deliberately outside `server-only`: the API route validates
 * with the same schemas the client uses, and the XP preview / row
 * normalisation are unit-tested directly. The database's definer RPCs remain
 * the authority (there is no client write path); these helpers only shape the
 * request and the optimistic preview.
 *
 * XP policy (TEACH-02): every attendance award is append-only in
 * `ppg_xp_ledger` and is never revoked by editing the attendance record. The
 * preview therefore shows the session's ledger total after saving: awards that
 * already exist stay counted, and only not-yet-awarded components add XP.
 * Behaviour points are locked at their awarded value once awarded (the UI
 * disables the select and the save RPC rejects a different value), so the
 * preview, the saved response and the ledger always agree.
 */

export const ATTENDANCE_BEHAVIOR_VALUES = [0, 5, 10] as const
export type AttendanceBehavior = (typeof ATTENDANCE_BEHAVIOR_VALUES)[number]

export const ATTENDANCE_XP = {
  present: 10,
  early: 5,
  earlySubmission: 5,
} as const

export const ATTENDANCE_AWARD_EVENT_TYPES = [
  'attendance_present',
  'attendance_early',
  'early_submission',
  'behavior_award',
] as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MODULE_KEY = /^(module|chapter)-\d{2}$/

/** True only for a real calendar date in YYYY-MM-DD form. `2026-02-30` and
 * `2026-13-01` are rejected before they can reach Postgres `date` parsing. */
export function isRealIsoDate(value: string): boolean {
  if (!DATE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false
  if (year < 1900 || year > 2999 || month < 1 || month > 12 || day < 1) return false
  // Day 0 of the next month is the last day of the requested month.
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return day <= daysInMonth
}

/** The awards already written to the ledger for one learner in one session.
 * Once true / positive, the award is earned and never revoked by an edit. */
export interface AttendanceAwardState {
  present: boolean
  early: boolean
  earlySubmission: boolean
  behavior: number
}

export const NO_ATTENDANCE_AWARDS: AttendanceAwardState = {
  present: false,
  early: false,
  earlySubmission: false,
  behavior: 0,
}

/** One roster row as the teacher edits it. */
export interface AttendanceDraftRow {
  learnerId: string
  present: boolean
  earlyBird: boolean
  earlySubmission: boolean
  behaviorPoints: AttendanceBehavior
  awarded: AttendanceAwardState
}

/** One row as the RPC/overview returns it (snake_case wire shape). */
export interface AttendanceRecordRow {
  learner_id: string
  present: boolean
  early_bird: boolean
  early_submission: boolean
  behavior_points: number
  /** Ledger awards already earned for this learner in this session. */
  awarded?: Partial<AttendanceAwardState>
}

export interface AttendanceSessionRow {
  id: string
  module_key: string
  session_date: string
  label_th: string | null
  label_en: string | null
  present_count: number
  early_count: number
  early_submission_count: number
  behavior_total: number
  xp_total: number
  records: AttendanceRecordRow[]
}

export interface AttendanceOverview {
  sessions: AttendanceSessionRow[]
}

/** A `ppg_xp_ledger` row for an attendance event type. */
export interface AttendanceLedgerAwardRow {
  learner_id: string
  event_type: (typeof ATTENDANCE_AWARD_EVENT_TYPES)[number]
  event_ref: string
  amount: number
}

export const createAttendanceSessionSchema = z
  .object({
    action: z.literal('create'),
    session_date: z.string().refine(isRealIsoDate, { message: 'invalid_date' }),
    module_key: z.string().regex(MODULE_KEY),
    label_th: z.string().trim().max(120).optional(),
    label_en: z.string().trim().max(120).optional(),
  })
  .strict()

export const attendanceRowSchema = z
  .object({
    learner_id: z.string().regex(UUID),
    present: z.boolean(),
    early_bird: z.boolean(),
    // Optional so a page loaded before this deploy (an older cached client)
    // can still save: the database function already defaults it to false.
    early_submission: z.boolean().optional().default(false),
    behavior_points: z.union([z.literal(0), z.literal(5), z.literal(10)]),
  })
  .strict()

export const saveAttendanceSchema = z
  .object({
    action: z.literal('save'),
    session_id: z.string().regex(UUID),
    rows: z.array(attendanceRowSchema).min(1, { message: 'rows_required' }).max(500),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>()
    value.rows.forEach((row, index) => {
      const key = row.learner_id.toLowerCase()
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['rows', index, 'learner_id'],
          message: 'duplicate_learner',
        })
      }
      seen.add(key)
    })
  })

export const attendanceRequestSchema = z.discriminatedUnion('action', [
  createAttendanceSessionSchema,
  saveAttendanceSchema,
])

export type AttendanceRequest = z.infer<typeof attendanceRequestSchema>

export type AttendanceErrorCode =
  | 'invalid_input'
  | 'invalid_date'
  | 'duplicate_learner'
  | 'behavior_locked'
  | 'session_date_required'
  | 'module_required'
  | 'module_missing'
  | 'session_required'
  | 'session_missing'
  | 'rows_required'
  | 'rows_denied'
  | 'row_denied'
  | 'learner_required'
  | 'forbidden_target'
  | 'behavior_denied'
  | 'unauthorized'
  | 'forbidden'
  | 'not_configured'
  | 'not_found'
  | 'server_error'

/** The `attendance.errors.<camelCase>` message key for an error code. */
export function attendanceErrorMessageKey(code: AttendanceErrorCode): string {
  const camel = code.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase())
  return `errors.${camel}`
}

/** Map a DB RPC error message / code to a stable code + HTTP status. */
export function attendanceErrorFromMessage(message: string): {
  code: AttendanceErrorCode
  status: number
} {
  const prefix = message.toLowerCase().split(':', 1)[0]?.trim() ?? ''
  const known: Record<string, AttendanceErrorCode> = {
    permission_denied: 'forbidden',
    forbidden_target: 'forbidden_target',
    duplicate_learner: 'duplicate_learner',
    behavior_locked: 'behavior_locked',
    session_required: 'session_required',
    session_missing: 'session_missing',
    module_required: 'module_required',
    module_missing: 'module_missing',
    rows_required: 'rows_required',
    rows_denied: 'rows_denied',
    row_denied: 'row_denied',
    learner_required: 'learner_required',
    behavior_denied: 'behavior_denied',
    session_date_required: 'session_date_required',
    invalid_date: 'invalid_date',
    duplicate_learner_rows: 'duplicate_learner',
  }
  const code = known[prefix]
  if (code) {
    return {
      code,
      status: code === 'forbidden' || code === 'forbidden_target' ? 403 : 400,
    }
  }
  if (message.toLowerCase().includes('date/time field value out of range')) {
    return { code: 'invalid_date', status: 400 }
  }
  return { code: 'server_error', status: 500 }
}

export function isAttendanceBehavior(value: unknown): value is AttendanceBehavior {
  return value === 0 || value === 5 || value === 10
}

function normaliseAwards(awarded?: Partial<AttendanceAwardState>): AttendanceAwardState {
  return {
    present: awarded?.present === true,
    early: awarded?.early === true,
    earlySubmission: awarded?.earlySubmission === true,
    behavior: isAttendanceBehavior(awarded?.behavior) ? awarded.behavior : 0,
  }
}

/** Early-bird only counts while present; the UI disables the control and the
 * database carries the same CHECK. */
export function effectiveEarlyBird(present: boolean, earlyBird: boolean): boolean {
  return present && earlyBird
}

/** Early submission only counts while present, like early-bird; the UI
 * disables the control and the database carries the same CHECK. */
export function effectiveEarlySubmission(present: boolean, earlySubmission: boolean): boolean {
  return present && earlySubmission
}

/** The XP of components already earned in the ledger for this row. */
export function awardedXp(
  awarded?: Partial<AttendanceAwardState>,
): number {
  const state = normaliseAwards(awarded)
  return (
    (state.present ? ATTENDANCE_XP.present : 0) +
    (state.early ? ATTENDANCE_XP.early : 0) +
    (state.earlySubmission ? ATTENDANCE_XP.earlySubmission : 0) +
    state.behavior
  )
}

/** The session total XP after saving this draft: already-awarded ledger
 * components stay counted (the ledger never revokes), and every component not
 * yet in the ledger adds its value once. This equals the save RPC's
 * `xp_total` and the overview's ledger total. */
export function rowXp(
  row: Pick<AttendanceDraftRow, 'present' | 'earlyBird' | 'earlySubmission' | 'behaviorPoints' | 'awarded'>,
): number {
  const awarded = normaliseAwards(row.awarded)
  let total = awardedXp(awarded)
  if (row.present && !awarded.present) total += ATTENDANCE_XP.present
  if (row.present && row.earlyBird && !awarded.early) total += ATTENDANCE_XP.early
  if (row.present && row.earlySubmission && !awarded.earlySubmission) {
    total += ATTENDANCE_XP.earlySubmission
  }
  if (row.behaviorPoints > 0 && awarded.behavior === 0) total += row.behaviorPoints
  return total
}

/** The live per-session XP preview the form shows before saving. */
export function sessionXpPreview(rows: readonly AttendanceDraftRow[]): number {
  return rows.reduce((total, row) => total + rowXp(row), 0)
}

/** The array the save route sends: snake_case, early-bird and early-submission
 * normalised so neither can be true while absent, and locked behaviour values
 * sent at their awarded value. */
export function toAttendancePayload(rows: readonly AttendanceDraftRow[]) {
  return rows.map((row) => ({
    learner_id: row.learnerId,
    present: row.present,
    early_bird: effectiveEarlyBird(row.present, row.earlyBird),
    early_submission: effectiveEarlySubmission(row.present, row.earlySubmission),
    behavior_points:
      row.awarded.behavior > 0 && isAttendanceBehavior(row.awarded.behavior)
        ? row.awarded.behavior
        : row.behaviorPoints,
  }))
}

/** Seed the editor: saved records win, every other learner gets the empty
 * default (absent, no early bird, no early submission, zero behaviour).
 * Unknown/retired learner ids in a saved record are ignored because the roster
 * is the authority. An awarded behaviour value is locked at the ledger's
 * amount. */
export function buildDraftRows(
  rosterIds: readonly string[],
  saved: readonly AttendanceRecordRow[],
): AttendanceDraftRow[] {
  const byId = new Map(saved.map((record) => [record.learner_id, record]))
  return rosterIds.map((learnerId) => {
    const record = byId.get(learnerId)
    const awarded = normaliseAwards(record?.awarded)
    return {
      learnerId,
      present: record?.present === true,
      earlyBird: record?.early_bird === true,
      earlySubmission: record?.early_submission === true,
      behaviorPoints:
        awarded.behavior > 0
          ? (awarded.behavior as AttendanceBehavior)
          : isAttendanceBehavior(record?.behavior_points)
            ? record.behavior_points
            : 0,
      awarded,
    }
  })
}

/** Replace one row immutably; un-ticking present always clears early-bird and
 * early submission, and an already-awarded behaviour value never changes. */
export function updateDraftRow(
  rows: readonly AttendanceDraftRow[],
  learnerId: string,
  patch: Partial<Pick<AttendanceDraftRow, 'present' | 'earlyBird' | 'earlySubmission' | 'behaviorPoints'>>,
): AttendanceDraftRow[] {
  return rows.map((row) => {
    if (row.learnerId !== learnerId) return row
    const next = { ...row, ...patch }
    const locked = row.awarded.behavior > 0
    const behaviorPoints = locked
      ? (row.awarded.behavior as AttendanceBehavior)
      : isAttendanceBehavior(next.behaviorPoints)
        ? next.behaviorPoints
        : 0
    return {
      ...next,
      behaviorPoints,
      earlyBird: effectiveEarlyBird(next.present, next.earlyBird),
      earlySubmission: effectiveEarlySubmission(next.present, next.earlySubmission),
    }
  })
}

/** Apply one patch to a set of rows (the roster's "select all present"
 * toggle). Every touched row goes through `updateDraftRow`, so un-ticking
 * present clears early-bird and early submission and behaviour values stay as
 * they were. A plain present patch never ticks early submission. */
export function updateDraftRows(
  rows: readonly AttendanceDraftRow[],
  learnerIds: readonly string[],
  patch: Partial<Pick<AttendanceDraftRow, 'present' | 'earlyBird' | 'earlySubmission' | 'behaviorPoints'>>,
): AttendanceDraftRow[] {
  const targets = new Set(learnerIds)
  return rows.map((row) =>
    targets.has(row.learnerId) ? updateDraftRow([row], row.learnerId, patch)[0] : row,
  )
}

/** Attach ledger awards to each session's saved records. The overview RPC
 * returns the current editable records; the ledger rows are the append-only
 * award history the preview must mirror. */
export function withAttendanceAwards(
  sessions: readonly AttendanceSessionRow[],
  awards: readonly AttendanceLedgerAwardRow[],
): AttendanceSessionRow[] {
  const bySession = new Map<string, Map<string, AttendanceAwardState>>()
  for (const award of awards) {
    if (!ATTENDANCE_AWARD_EVENT_TYPES.includes(award.event_type)) continue
    const sessionId = award.event_ref
    const learnerId = award.learner_id
    const current = bySession.get(sessionId) ?? new Map<string, AttendanceAwardState>()
    const state = current.get(learnerId) ?? { ...NO_ATTENDANCE_AWARDS }
    if (award.event_type === 'attendance_present') state.present = true
    if (award.event_type === 'attendance_early') state.early = true
    if (award.event_type === 'early_submission') state.earlySubmission = true
    if (award.event_type === 'behavior_award') {
      state.behavior = Math.max(state.behavior, Number(award.amount) || 0)
    }
    current.set(learnerId, state)
    bySession.set(sessionId, current)
  }
  return sessions.map((session) => {
    const map = bySession.get(session.id)
    return {
      ...session,
      records: session.records.map((record) => ({
        ...record,
        awarded: map?.get(record.learner_id) ?? { ...NO_ATTENDANCE_AWARDS },
      })),
    }
  })
}

/** Local YYYY-MM-DD (not UTC) for the create form's default date. */
export function localIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
