/**
 * Pure audit-view logic (ADMIN-06): action/field/value -> Thai message key
 * maps, Asia/Bangkok timestamp formatting, query parsing, filtering and
 * pagination. Everything returns i18n keys (resolved against
 * `messages/th.json` by the page) so the UI carries no English snake_case
 * action names or UTC ISO timestamps, and this module is importable by both
 * the server page and the unit tests (no server-only import).
 */

export interface AuditEventLike {
  id: string
  actor_id?: string | null
  action: string
  target_type: string
  target_id: string
  details: Record<string, unknown>
  created_at: string
}

export const AUDIT_KNOWN_ACTIONS = [
  'role_change',
  'consent',
  'prettest_unlock_override',
  'provision',
  'publication',
  'research_export',
  'pdf_summary',
  'student_edit',
  'student_password_reset',
  'student_delete',
  'attendance_save',
  'login_failed',
  'login_throttled',
  'change_password_failed',
  'change_password_throttled',
] as const

export const AUDIT_FETCH_LIMITS = [50, 100, 200] as const
export const AUDIT_DEFAULT_LIMIT = 100
export const AUDIT_MAX_LIMIT = 200
export const AUDIT_PAGE_SIZE = 20

const ACTION_KEYS: Record<string, string> = {
  role_change: 'audit.actions.role_change',
  consent: 'audit.actions.consent',
  prettest_unlock_override: 'audit.actions.prettest_unlock_override',
  provision: 'audit.actions.provision',
  publication: 'audit.actions.publication',
  research_export: 'audit.actions.research_export',
  pdf_summary: 'audit.actions.pdf_summary',
  student_edit: 'audit.actions.student_edit',
  student_password_reset: 'audit.actions.student_password_reset',
  student_delete: 'audit.actions.student_delete',
  attendance_save: 'audit.actions.attendance_save',
  login_failed: 'audit.actions.login_failed',
  login_throttled: 'audit.actions.login_throttled',
  change_password_failed: 'audit.actions.change_password_failed',
  change_password_throttled: 'audit.actions.change_password_throttled',
}

const TARGET_TYPE_KEYS: Record<string, string> = {
  profile: 'audit.targets.profile',
  account: 'audit.targets.account',
  session: 'audit.targets.session',
  cohort: 'audit.targets.cohort',
  module: 'audit.targets.module',
  lesson: 'audit.targets.lesson',
  publication: 'audit.targets.publication',
  auth: 'audit.targets.auth',
}

const DETAIL_FIELD_KEYS: Record<string, string> = {
  old_role: 'audit.fields.old_role',
  new_role: 'audit.fields.new_role',
  sessions_revoked: 'audit.fields.sessions_revoked',
  student_id: 'audit.fields.student_id',
  full_name: 'audit.fields.full_name',
  line_result: 'audit.fields.line_result',
  old_consent: 'audit.fields.old_consent',
  new_consent: 'audit.fields.new_consent',
  old_override: 'audit.fields.old_override',
  new_override: 'audit.fields.new_override',
  old_state: 'audit.fields.old_state',
  new_state: 'audit.fields.new_state',
  format: 'audit.fields.format',
  participant_count: 'audit.fields.participant_count',
  report: 'audit.fields.report',
  pretest_submitted: 'audit.fields.pretest_submitted',
  posttest_submitted: 'audit.fields.posttest_submitted',
  rubric_review_count: 'audit.fields.rubric_review_count',
  survey_submitted: 'audit.fields.survey_submitted',
  module_key: 'audit.fields.module_key',
  session_date: 'audit.fields.session_date',
  rows: 'audit.fields.rows',
  present: 'audit.fields.present',
  early: 'audit.fields.early',
  early_submission: 'audit.fields.early_submission',
  behavior_points: 'audit.fields.behavior_points',
  target_profile_id: 'audit.fields.target_profile_id',
  old_student_id: 'audit.fields.old_student_id',
  new_student_id: 'audit.fields.new_student_id',
  old_full_name: 'audit.fields.old_full_name',
  new_full_name: 'audit.fields.new_full_name',
  handle_kind: 'audit.fields.handle_kind',
  handle_hash: 'audit.fields.handle_hash',
  ip_hash: 'audit.fields.ip_hash',
  reason: 'audit.fields.reason',
  retry_after_seconds: 'audit.fields.retry_after_seconds',
}

const ROLE_VALUES = new Set(['learner', 'teacher', 'admin'])
const LINE_RESULT_VALUES = new Set(['created', 'duplicate', 'malformed'])
const PUBLICATION_STATES = new Set(['draft', 'published', 'archived'])
const BOOLEAN_DETAIL_FIELDS = new Set([
  'old_consent',
  'new_consent',
  'old_override',
  'new_override',
  'sessions_revoked',
  'pretest_submitted',
  'posttest_submitted',
  'survey_submitted',
])

export function auditActionKey(action: string): string | null {
  return ACTION_KEYS[action] ?? null
}

export function auditTargetTypeKey(targetType: string): string | null {
  return TARGET_TYPE_KEYS[targetType] ?? null
}

export function auditDetailFieldKey(field: string): string | null {
  return DETAIL_FIELD_KEYS[field] ?? null
}

function rawDetailValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return String(value)
}

/** Truncate the hashed auth identifiers for display; full values stay in the
 * database only. */
function maskHash(value: string): string {
  return value.length > 10 ? `${value.slice(0, 8)}…` : value
}

/** The Thai message key for a known detail value, or null when the raw value
 * is already readable (counts, dates, module keys, file formats). */
export function auditDetailValueKey(field: string, value: string): string | null {
  if (field === 'old_role' || field === 'new_role') {
    return ROLE_VALUES.has(value) ? `roles.${value}` : null
  }
  if (field === 'line_result') {
    return LINE_RESULT_VALUES.has(value) ? `provisioning.line.${value}` : null
  }
  if (field === 'old_state' || field === 'new_state') {
    return PUBLICATION_STATES.has(value) ? `audit.values.state_${value}` : null
  }
  if (BOOLEAN_DETAIL_FIELDS.has(field)) {
    if (value === 'true' || value === 'yes') return 'audit.values.yes'
    if (value === 'false' || value === 'no') return 'audit.values.no'
    return null
  }
  if (field === 'report' && value === 'cohort_summary') return 'audit.values.report_cohort_summary'
  if (field === 'handle_kind') {
    return ['student_id', 'email', 'handle', 'unknown'].includes(value)
      ? `audit.values.handle_kind_${value}`
      : null
  }
  if (field === 'reason') {
    return ['invalid_credentials', 'handle', 'ip', 'account'].includes(value)
      ? `audit.values.reason_${value}`
      : null
  }
  return null
}

export function auditTargetValueKey(targetId: string): string | null {
  return targetId === 'all_participants' ? 'audit.values.target_all_participants' : null
}

export interface AuditDetailEntry {
  key: string
  rawValue: string
  labelKey: string | null
  valueKey: string | null
}

/** Readable key/value entries for ONE event's details (rendered as a definition
 * list, never raw JSON). */
export function auditDetailEntries(details: Record<string, unknown> | null | undefined): AuditDetailEntry[] {
  if (!details) return []
  return Object.entries(details).map(([key, value]) => {
    const rawValue = rawDetailValue(value)
    const displayValue = key === 'handle_hash' || key === 'ip_hash' ? maskHash(rawValue) : rawValue
    return {
      key,
      rawValue: displayValue,
      labelKey: auditDetailFieldKey(key),
      valueKey: auditDetailValueKey(key, rawValue),
    }
  })
}

const BANGKOK_TIME_ZONE = 'Asia/Bangkok'

const bangkokFormatter = new Intl.DateTimeFormat('th-TH', {
  timeZone: BANGKOK_TIME_ZONE,
  calendar: 'buddhist',
  numberingSystem: 'latn',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const bangkokDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BANGKOK_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Format an ISO timestamp in Asia/Bangkok (Thai Buddhist calendar, 24-hour
 * clock). Invalid input renders an em dash, never "Invalid Date". */
export function formatAuditTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return bangkokFormatter.format(date)
}

/** The Bangkok calendar date (YYYY-MM-DD) of an ISO timestamp, used by the
 * date filter and its validation. */
export function bangkokDateKey(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = bangkokDateFormatter.formatToParts(date)
  const year = parts.find((part) => part.type === 'year')?.value ?? ''
  const month = parts.find((part) => part.type === 'month')?.value ?? ''
  const day = parts.find((part) => part.type === 'day')?.value ?? ''
  return `${year}-${month}-${day}`
}

function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export interface AuditQuery {
  limit: number
  action: string | undefined
  date: string | undefined
  page: number
}

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]
  return value
}

/** Validate/normalize the audit page's GET query params. Invalid values fall
 * back to safe defaults; nothing arbitrary reaches the RPC or the UI copy. */
export function parseAuditQuery(
  input: Record<string, string | string[] | undefined>,
): AuditQuery {
  const rawLimit = firstParam(input.limit)
  const parsedLimit = rawLimit === undefined ? NaN : Number(rawLimit)
  const limit =
    Number.isInteger(parsedLimit) && parsedLimit >= 1 && parsedLimit <= AUDIT_MAX_LIMIT
      ? parsedLimit
      : AUDIT_DEFAULT_LIMIT

  const rawAction = firstParam(input.action)?.trim() ?? ''
  const action = (AUDIT_KNOWN_ACTIONS as readonly string[]).includes(rawAction) ? rawAction : undefined

  const rawDate = firstParam(input.date)?.trim() ?? ''
  const date = isDateKey(rawDate) ? rawDate : undefined

  const rawPage = firstParam(input.page)
  const parsedPage = rawPage === undefined ? NaN : Number(rawPage)
  const page = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1

  return { limit, action, date, page }
}

export function filterAuditEvents<T extends AuditEventLike>(
  events: readonly T[],
  query: Pick<AuditQuery, 'action' | 'date'>,
): T[] {
  return events.filter((event) => {
    if (query.action && event.action !== query.action) return false
    if (query.date && bangkokDateKey(event.created_at) !== query.date) return false
    return true
  })
}

export interface AuditPagination<T> {
  items: T[]
  page: number
  totalPages: number
  total: number
  pageSize: number
}

export function paginateAuditEvents<T>(
  events: readonly T[],
  page: number,
  pageSize: number = AUDIT_PAGE_SIZE,
): AuditPagination<T> {
  const safeSize = Math.max(1, Math.floor(pageSize))
  const total = events.length
  const totalPages = Math.max(1, Math.ceil(total / safeSize))
  const requested = Number.isFinite(page) ? Math.floor(page) : 1
  const clamped = Math.min(Math.max(1, requested), totalPages)
  const start = (clamped - 1) * safeSize
  return {
    items: events.slice(start, start + safeSize),
    page: clamped,
    totalPages,
    total,
    pageSize: safeSize,
  }
}
