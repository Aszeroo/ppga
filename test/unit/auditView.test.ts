import { test, expect } from 'vitest'

import thMessages from '../../messages/th.json'
import {
  AUDIT_KNOWN_ACTIONS,
  auditActionKey,
  auditDetailEntries,
  auditDetailFieldKey,
  auditDetailValueKey,
  auditTargetTypeKey,
  auditTargetValueKey,
  bangkokDateKey,
  filterAuditEvents,
  formatAuditTime,
  paginateAuditEvents,
  parseAuditQuery,
  type AuditEventLike,
} from '../../lib/auditView'

/**
 * Phase 1 ADMIN-06 pure tests: every action/field/value maps to a non-empty
 * Thai message, timestamps render in Asia/Bangkok (Buddhist calendar), and
 * query parsing/filtering/pagination are deterministic without a database.
 */

const admin = thMessages.admin as {
  audit: {
    actions: Record<string, string>
    fields: Record<string, string>
    values: Record<string, string>
    targets: Record<string, string>
    unknownAction: string
  }
  roles: Record<string, string>
  provisioning: { line: Record<string, string> }
}

function messageAt(path: string): string | undefined {
  let current: unknown = admin
  for (const part of path.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return typeof current === 'string' ? current : undefined
}

test('every known audit action maps to Thai copy', () => {
  for (const action of AUDIT_KNOWN_ACTIONS) {
    const key = auditActionKey(action)
    expect(key, action).toBeTruthy()
    expect(admin.audit.actions[action], action).toBeTruthy()
    expect(messageAt(key!), action).toBeTruthy()
  }
  expect(auditActionKey('legacy_action')).toBeNull()
  expect(admin.audit.unknownAction).toBeTruthy()
})

test('detail fields map to Thai labels and values map to Thai copy', () => {
  const fields = [
    'old_role', 'new_role', 'sessions_revoked', 'student_id', 'full_name',
    'line_result', 'old_consent', 'new_consent', 'old_override', 'new_override',
    'old_state', 'new_state', 'format', 'participant_count', 'report',
    'pretest_submitted', 'posttest_submitted', 'rubric_review_count',
    'survey_submitted', 'module_key', 'session_date', 'rows', 'present',
    'early', 'early_submission', 'behavior_points', 'target_profile_id',
    'old_student_id', 'new_student_id', 'old_full_name', 'new_full_name',
    'handle_kind', 'handle_hash', 'ip_hash', 'reason', 'retry_after_seconds',
  ]
  for (const field of fields) {
    const key = auditDetailFieldKey(field)
    expect(key, field).toBeTruthy()
    expect(admin.audit.fields[field], field).toBeTruthy()
    expect(messageAt(key!), field).toBeTruthy()
  }

  const entries = auditDetailEntries({
    old_role: 'learner',
    new_role: 'teacher',
    old_consent: 'false',
    new_consent: 'true',
    line_result: 'duplicate',
    old_state: 'draft',
    new_state: 'published',
    report: 'cohort_summary',
    participant_count: 12,
  })
  const byKey = Object.fromEntries(entries.map((entry) => [entry.key, entry]))
  expect(byKey.old_role.labelKey).toBe('audit.fields.old_role')
  expect(messageAt(byKey.old_role.valueKey!)).toBe(admin.roles.learner)
  expect(messageAt(byKey.new_role.valueKey!)).toBe(admin.roles.teacher)
  expect(messageAt(byKey.old_consent.valueKey!)).toBe(admin.audit.values.no)
  expect(messageAt(byKey.new_consent.valueKey!)).toBe(admin.audit.values.yes)
  expect(messageAt(byKey.line_result.valueKey!)).toBe(admin.provisioning.line.duplicate)
  expect(messageAt(byKey.old_state.valueKey!)).toBe(admin.audit.values.state_draft)
  expect(messageAt(byKey.new_state.valueKey!)).toBe(admin.audit.values.state_published)
  expect(messageAt(byKey.report.valueKey!)).toBe(admin.audit.values.report_cohort_summary)
  expect(byKey.participant_count.rawValue).toBe('12')
  expect(byKey.participant_count.valueKey).toBeNull()

  expect(auditDetailEntries({ unknown_field: 'x' })[0].labelKey).toBeNull()
  expect(auditDetailValueKey('format', 'csv')).toBeNull()
  expect(auditDetailEntries(null)).toEqual([])
})

test('target types and special target ids map to Thai copy', () => {
  for (const [targetType, thai] of Object.entries(admin.audit.targets)) {
    expect(auditTargetTypeKey(targetType)).toBe(`audit.targets.${targetType}`)
    expect(messageAt(auditTargetTypeKey(targetType)!)).toBe(thai)
  }
  expect(auditTargetTypeKey('legacy')).toBeNull()
  expect(messageAt(auditTargetValueKey('all_participants')!)).toBe(admin.audit.values.target_all_participants)
  expect(auditTargetValueKey('64110001')).toBeNull()
})

test('timestamps format in Asia/Bangkok (Buddhist calendar, 24-hour)', () => {
  // 17:30:05 UTC on 20 Dec 2026 is 00:30:05 on 21 Dec 2026 in Bangkok.
  const formatted = formatAuditTime('2026-12-20T17:30:05Z')
  expect(formatted).toContain('21')
  expect(formatted).toContain('00:30:05')
  expect(formatted).toContain('2569')
  expect(formatted).not.toContain('17:30')
  expect(formatAuditTime('not-a-date')).toBe('\u2014')
  expect(bangkokDateKey('2026-12-20T16:59:59Z')).toBe('2026-12-20')
  expect(bangkokDateKey('2026-12-20T17:00:00Z')).toBe('2026-12-21')
  expect(bangkokDateKey('bad')).toBe('')
})

test('parseAuditQuery validates and defaults filters/pagination', () => {
  expect(parseAuditQuery({})).toEqual({ limit: 100, action: undefined, date: undefined, page: 1 })
  expect(parseAuditQuery({ limit: '200', action: 'role_change', date: '2026-12-21', page: '3' })).toEqual({
    limit: 200,
    action: 'role_change',
    date: '2026-12-21',
    page: 3,
  })
  expect(parseAuditQuery({ limit: '0' }).limit).toBe(100)
  expect(parseAuditQuery({ limit: '201' }).limit).toBe(100)
  expect(parseAuditQuery({ limit: 'abc' }).limit).toBe(100)
  expect(parseAuditQuery({ limit: '50' }).limit).toBe(50)
  expect(parseAuditQuery({ action: 'bad action!' }).action).toBeUndefined()
  expect(parseAuditQuery({ action: 'made_up_action' }).action).toBeUndefined()
  expect(parseAuditQuery({ action: ['consent', 'role_change'] }).action).toBe('consent')
  expect(parseAuditQuery({ date: '2026-02-30' }).date).toBeUndefined()
  expect(parseAuditQuery({ date: 'nope' }).date).toBeUndefined()
  expect(parseAuditQuery({ page: '0' }).page).toBe(1)
  expect(parseAuditQuery({ page: '-2' }).page).toBe(1)
  expect(parseAuditQuery({ page: 'x' }).page).toBe(1)
})

const makeEvent = (overrides: Partial<AuditEventLike> = {}): AuditEventLike => ({
  id: 'e1',
  action: 'role_change',
  target_type: 'profile',
  target_id: 'p1',
  details: {},
  created_at: '2026-12-20T16:00:00Z',
  ...overrides,
})

test('filterAuditEvents filters by action and Bangkok calendar date', () => {
  const events = [
    makeEvent({ id: 'a', action: 'role_change', created_at: '2026-12-20T16:59:00Z' }),
    makeEvent({ id: 'b', action: 'consent', created_at: '2026-12-20T17:00:00Z' }),
    makeEvent({ id: 'c', action: 'role_change', created_at: '2026-12-20T18:00:00Z' }),
  ]
  expect(filterAuditEvents(events, { action: 'role_change', date: undefined }).map((e) => e.id)).toEqual(['a', 'c'])
  expect(filterAuditEvents(events, { action: undefined, date: '2026-12-21' }).map((e) => e.id)).toEqual(['b', 'c'])
  expect(filterAuditEvents(events, { action: 'consent', date: '2026-12-21' }).map((e) => e.id)).toEqual(['b'])
  expect(filterAuditEvents(events, { action: undefined, date: '2026-12-20' }).map((e) => e.id)).toEqual(['a'])
})

test('paginateAuditEvents slices and clamps out-of-range pages', () => {
  const events = Array.from({ length: 45 }, (_, index) => makeEvent({ id: `e${index}` }))
  const first = paginateAuditEvents(events, 1, 20)
  expect(first.items).toHaveLength(20)
  expect(first).toMatchObject({ page: 1, totalPages: 3, total: 45, pageSize: 20 })
  expect(first.items[0].id).toBe('e0')

  const last = paginateAuditEvents(events, 3, 20)
  expect(last.items).toHaveLength(5)
  expect(last.items[0].id).toBe('e40')

  const clamped = paginateAuditEvents(events, 99, 20)
  expect(clamped.page).toBe(3)
  expect(clamped.items).toHaveLength(5)

  const empty = paginateAuditEvents([], 5, 20)
  expect(empty).toMatchObject({ items: [], page: 1, totalPages: 1, total: 0 })
})

test('auth audit events map to Thai actions/targets/fields/values and mask hashes', () => {
  for (const action of ['login_failed', 'login_throttled', 'change_password_failed', 'change_password_throttled']) {
    expect(auditActionKey(action)).toBe(`audit.actions.${action}`)
  }
  expect(auditTargetTypeKey('auth')).toBe('audit.targets.auth')
  for (const field of ['handle_kind', 'handle_hash', 'ip_hash', 'reason', 'retry_after_seconds']) {
    expect(auditDetailFieldKey(field)).toBe(`audit.fields.${field}`)
  }
  for (const kind of ['student_id', 'email', 'handle', 'unknown']) {
    expect(auditDetailValueKey('handle_kind', kind)).toBe(`audit.values.handle_kind_${kind}`)
  }
  for (const reason of ['invalid_credentials', 'handle', 'ip', 'account']) {
    expect(auditDetailValueKey('reason', reason)).toBe(`audit.values.reason_${reason}`)
  }
  const entries = auditDetailEntries({
    handle_hash: 'abcdef0123456789abcdef0123456789',
    ip_hash: '0123456789abcdef0123456789abcdef',
    handle_kind: 'handle',
    reason: 'invalid_credentials',
    retry_after_seconds: 900,
  })
  const byKey = Object.fromEntries(entries.map((entry) => [entry.key, entry]))
  expect(byKey.handle_hash.rawValue).toBe('abcdef01\u2026')
  expect(byKey.ip_hash.rawValue).toBe('01234567\u2026')
  expect(byKey.handle_hash.valueKey).toBeNull()
  expect(messageAt(byKey.handle_kind.valueKey!)).toBeTruthy()
  expect(messageAt(byKey.reason.valueKey!)).toBeTruthy()
  expect(byKey.retry_after_seconds.rawValue).toBe('900')
})
