import { describe, expect, test } from 'vitest'

import {
  ATTENDANCE_XP,
  NO_ATTENDANCE_AWARDS,
  attendanceErrorFromMessage,
  attendanceRequestSchema,
  buildDraftRows,
  createAttendanceSessionSchema,
  effectiveEarlyBird,
  effectiveEarlySubmission,
  isAttendanceBehavior,
  isRealIsoDate,
  localIsoDate,
  rowXp,
  saveAttendanceSchema,
  sessionXpPreview,
  toAttendancePayload,
  updateDraftRow,
  updateDraftRows,
  withAttendanceAwards,
  type AttendanceDraftRow,
  type AttendanceSessionRow,
} from '../../lib/attendance'

const LEARNER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const LEARNER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const SESSION = 'cccccccc-cccc-cccc-cccc-cccccccccccc'

const draft = (overrides: Partial<AttendanceDraftRow> = {}): AttendanceDraftRow => ({
  learnerId: LEARNER_A,
  present: false,
  earlyBird: false,
  earlySubmission: false,
  behaviorPoints: 0,
  awarded: NO_ATTENDANCE_AWARDS,
  ...overrides,
})

describe('attendance XP math', () => {
  test('present alone is +10', () => {
    expect(rowXp(draft({ present: true }))).toBe(ATTENDANCE_XP.present)
  })

  test('present and early is +10 +5', () => {
    expect(rowXp(draft({ present: true, earlyBird: true }))).toBe(15)
  })

  test('early never counts while absent', () => {
    expect(effectiveEarlyBird(false, true)).toBe(false)
    expect(rowXp(draft({ present: false, earlyBird: true }))).toBe(0)
  })

  test('early submission is +5 with present and never counts while absent', () => {
    expect(rowXp(draft({ present: true, earlySubmission: true }))).toBe(15)
    expect(effectiveEarlySubmission(false, true)).toBe(false)
    expect(rowXp(draft({ present: false, earlySubmission: true }))).toBe(0)
  })

  test('present, early and early submission stack to +20', () => {
    expect(rowXp(draft({ present: true, earlyBird: true, earlySubmission: true }))).toBe(20)
  })

  test('behaviour adds the chosen 0/5/10', () => {
    expect(rowXp(draft({ behaviorPoints: 5 }))).toBe(5)
    expect(rowXp(draft({ present: true, behaviorPoints: 10 }))).toBe(20)
    expect(rowXp(draft({ present: true, earlyBird: true, behaviorPoints: 10 }))).toBe(25)
    expect(rowXp(draft({ present: true, earlySubmission: true, behaviorPoints: 10 }))).toBe(25)
  })

  test('the session preview sums every row', () => {
    const rows = [
      draft({ learnerId: LEARNER_A, present: true, earlyBird: true, earlySubmission: true, behaviorPoints: 10 }),
      draft({ learnerId: LEARNER_B, present: true }),
      draft({ present: false, earlySubmission: true, behaviorPoints: 5 }),
    ]
    expect(sessionXpPreview(rows)).toBe(30 + 10 + 5)
  })
})

describe('attendance draft normalisation', () => {
  test('saved records seed the draft; missing learners default to absent', () => {
    const rows = buildDraftRows([LEARNER_A, LEARNER_B], [
      {
        learner_id: LEARNER_B,
        present: true,
        early_bird: true,
        early_submission: true,
        behavior_points: 10,
      },
    ])
    expect(rows[0]).toEqual(draft())
    expect(rows[1]).toEqual(draft({
      learnerId: LEARNER_B,
      present: true,
      earlyBird: true,
      earlySubmission: true,
      behaviorPoints: 10,
    }))
  })

  test('an out-of-range saved behaviour falls back to 0', () => {
    const rows = buildDraftRows([LEARNER_A], [
      {
        learner_id: LEARNER_A,
        present: true,
        early_bird: false,
        early_submission: false,
        behavior_points: 7,
      },
    ])
    expect(rows[0].behaviorPoints).toBe(0)
  })

  test('un-ticking present clears early-bird and early submission in the same update', () => {
    const before = [draft({ present: true, earlyBird: true, earlySubmission: true })]
    const after = updateDraftRow(before, LEARNER_A, { present: false })
    expect(after[0].present).toBe(false)
    expect(after[0].earlyBird).toBe(false)
    expect(after[0].earlySubmission).toBe(false)
  })

  test('bulk select-all touches only the given learners and clears early-bird when absent', () => {
    const before = [
      draft({ learnerId: LEARNER_A, present: true, earlyBird: true, behaviorPoints: 10 }),
      draft({ learnerId: LEARNER_B, present: false, behaviorPoints: 5 }),
    ]
    const selected = updateDraftRows(before, [LEARNER_A], { present: false })
    expect(selected[0]).toEqual(draft({ learnerId: LEARNER_A, present: false, behaviorPoints: 10 }))
    expect(selected[1]).toEqual(before[1])

    const all = updateDraftRows(before, [LEARNER_A, LEARNER_B], { present: true })
    expect(all[0].present).toBe(true)
    expect(all[0].earlyBird).toBe(true)
    expect(all[1].present).toBe(true)
    expect(all[1].behaviorPoints).toBe(5)
  })

  test('a plain select-all present never ticks early submission', () => {
    const before = [
      draft({ learnerId: LEARNER_A }),
      draft({ learnerId: LEARNER_B, present: true, earlySubmission: true }),
    ]
    const all = updateDraftRows(before, [LEARNER_A, LEARNER_B], { present: true })
    expect(all[0].earlySubmission).toBe(false)
    // A manual per-learner choice survives the bulk present patch.
    expect(all[1].earlySubmission).toBe(true)
  })

  test('the payload normalises early-bird and early submission when absent', () => {
    const payload = toAttendancePayload([
      draft({ present: false, earlyBird: true, earlySubmission: true, behaviorPoints: 5 }),
    ])
    expect(payload[0]).toEqual({
      learner_id: LEARNER_A,
      present: false,
      early_bird: false,
      early_submission: false,
      behavior_points: 5,
    })
  })

  test('only 0, 5 and 10 are behaviour values', () => {
    expect(isAttendanceBehavior(0)).toBe(true)
    expect(isAttendanceBehavior(5)).toBe(true)
    expect(isAttendanceBehavior(10)).toBe(true)
    expect(isAttendanceBehavior(7)).toBe(false)
    expect(isAttendanceBehavior('5')).toBe(false)
  })

  test('localIsoDate is always YYYY-MM-DD', () => {
    expect(localIsoDate(new Date(2026, 10, 20))).toBe('2026-11-20')
    expect(localIsoDate(new Date(2026, 0, 3))).toBe('2026-01-03')
  })
})

describe('attendance request schemas', () => {
  test('create accepts a date and chapter key', () => {
    expect(createAttendanceSessionSchema.safeParse({
      action: 'create',
      session_date: '2026-11-20',
      module_key: 'chapter-01',
    }).success).toBe(true)
  })

  test('create rejects a malformed date, module key or extra field', () => {
    expect(createAttendanceSessionSchema.safeParse({
      action: 'create', session_date: '20-11-2026', module_key: 'chapter-01',
    }).success).toBe(false)
    expect(createAttendanceSessionSchema.safeParse({
      action: 'create', session_date: '2026-11-20', module_key: 'lesson-01',
    }).success).toBe(false)
    expect(createAttendanceSessionSchema.safeParse({
      action: 'create', session_date: '2026-11-20', module_key: 'chapter-01', role: 'admin',
    }).success).toBe(false)
  })

  test('save accepts the wire rows and rejects a bad behaviour value', () => {
    const row = {
      learner_id: LEARNER_A,
      present: true,
      early_bird: false,
      early_submission: true,
      behavior_points: 10,
    }
    expect(saveAttendanceSchema.safeParse({ action: 'save', session_id: SESSION, rows: [row] }).success).toBe(true)
    expect(saveAttendanceSchema.safeParse({
      action: 'save', session_id: SESSION, rows: [{ ...row, behavior_points: 7 }],
    }).success).toBe(false)
    expect(saveAttendanceSchema.safeParse({
      action: 'save', session_id: SESSION, rows: [{ ...row, early_submission: 'yes' }],
    }).success).toBe(false)
  })

  test('the request union routes by action', () => {
    expect(attendanceRequestSchema.safeParse({ action: 'nope' }).success).toBe(false)
  })
})

describe('calendar date validation', () => {
  test('real calendar dates pass; impossible dates fail', () => {
    expect(isRealIsoDate('2026-11-20')).toBe(true)
    expect(isRealIsoDate('2024-02-29')).toBe(true)
    expect(isRealIsoDate('2026-02-28')).toBe(true)
    expect(isRealIsoDate('2026-02-30')).toBe(false)
    expect(isRealIsoDate('2026-02-29')).toBe(false)
    expect(isRealIsoDate('2026-13-01')).toBe(false)
    expect(isRealIsoDate('2026-00-10')).toBe(false)
    expect(isRealIsoDate('2026-1-1')).toBe(false)
    expect(isRealIsoDate('not-a-date')).toBe(false)
  })

  test('the create schema rejects an impossible calendar date', () => {
    const result = createAttendanceSessionSchema.safeParse({
      action: 'create',
      session_date: '2026-02-30',
      module_key: 'chapter-01',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.message === 'invalid_date')).toBe(true)
    }
  })
})

describe('duplicate learner rejection', () => {
  test('a save payload may include each learner only once', () => {
    const row = {
      learner_id: LEARNER_A,
      present: true,
      early_bird: false,
      early_submission: false,
      behavior_points: 0,
    }
    expect(saveAttendanceSchema.safeParse({
      action: 'save',
      session_id: SESSION,
      rows: [row, row],
    }).success).toBe(false)
    const upper = { ...row, learner_id: LEARNER_A.toUpperCase() }
    expect(saveAttendanceSchema.safeParse({
      action: 'save',
      session_id: SESSION,
      rows: [row, upper],
    }).success).toBe(false)
    expect(saveAttendanceSchema.safeParse({
      action: 'save',
      session_id: SESSION,
      rows: [row, { ...row, learner_id: LEARNER_B }],
    }).success).toBe(true)
  })
})

describe('award-aware XP preview and behaviour lock', () => {
  test('already-awarded components stay counted after an edit', () => {
    const awarded = { present: true, early: true, earlySubmission: false, behavior: 0 }
    // Turning early-bird off does not revoke the ledger award: preview stays 15.
    expect(rowXp(draft({ present: true, earlyBird: false, awarded }))).toBe(15)
    // Turning present off keeps the earned attendance present award too.
    expect(rowXp(draft({ present: false, awarded }))).toBe(15)
    // A newly ticked early_submission adds +5 on top of the existing 15.
    expect(rowXp(draft({ present: true, earlyBird: false, earlySubmission: true, awarded }))).toBe(20)
  })

  test('awarded behaviour is locked and mixed with new components correctly', () => {
    const awarded = { present: false, early: false, earlySubmission: false, behavior: 5 }
    const row = draft({ present: true, behaviorPoints: 10, awarded })
    // Preview reports the ledger: locked behaviour 5 + new present 10 = 15.
    expect(rowXp(row)).toBe(15)
    const updated = updateDraftRow([row], LEARNER_A, { behaviorPoints: 10 })[0]!
    expect(updated.behaviorPoints).toBe(5)
    expect(toAttendancePayload([updated])[0]!.behavior_points).toBe(5)
  })

  test('behaviour can still be raised once before any award exists', () => {
    const row = draft({ present: true, behaviorPoints: 5 })
    expect(rowXp(row)).toBe(15)
    const raised = updateDraftRow([row], LEARNER_A, { behaviorPoints: 10 })[0]!
    expect(raised.behaviorPoints).toBe(10)
    expect(rowXp(raised)).toBe(20)
    expect(toAttendancePayload([raised])[0]!.behavior_points).toBe(10)
  })

  test('saved records seed awarded state and lock behaviour at the awarded amount', () => {
    const rows = buildDraftRows([LEARNER_A], [
      {
        learner_id: LEARNER_A,
        present: true,
        early_bird: false,
        early_submission: false,
        behavior_points: 10,
        awarded: { behavior: 5 },
      },
    ])
    expect(rows[0]!.behaviorPoints).toBe(5)
    expect(rows[0]!.awarded).toEqual({
      present: false,
      early: false,
      earlySubmission: false,
      behavior: 5,
    })
  })

  test('withAttendanceAwards maps ledger rows to the session records', () => {
    const session: AttendanceSessionRow = {
      id: SESSION,
      module_key: 'chapter-01',
      session_date: '2026-11-20',
      label_th: null,
      label_en: null,
      present_count: 1,
      early_count: 0,
      early_submission_count: 0,
      behavior_total: 10,
      xp_total: 20,
      records: [
        {
          learner_id: LEARNER_A,
          present: true,
          early_bird: false,
          early_submission: false,
          behavior_points: 10,
        },
      ],
    }
    const [enriched] = withAttendanceAwards([session], [
      { learner_id: LEARNER_A, event_type: 'attendance_present', event_ref: SESSION, amount: 10 },
      { learner_id: LEARNER_A, event_type: 'behavior_award', event_ref: SESSION, amount: 10 },
      { learner_id: LEARNER_B, event_type: 'attendance_present', event_ref: SESSION, amount: 10 },
    ])
    expect(enriched!.records[0]!.awarded).toEqual({
      present: true,
      early: false,
      earlySubmission: false,
      behavior: 10,
    })
    // Preview for the saved draft matches the session ledger total (20).
    const draftRows = buildDraftRows([LEARNER_A], enriched!.records)
    expect(sessionXpPreview(draftRows)).toBe(20)
  })
})

describe('attendance error codes', () => {
  test('maps database RPC errors to stable codes and statuses', () => {
    expect(attendanceErrorFromMessage('duplicate_learner: learner appears twice')).toEqual({
      code: 'duplicate_learner',
      status: 400,
    })
    expect(attendanceErrorFromMessage('behavior_locked: locked at 5')).toEqual({
      code: 'behavior_locked',
      status: 400,
    })
    expect(attendanceErrorFromMessage('permission_denied: staff only')).toEqual({
      code: 'forbidden',
      status: 403,
    })
    expect(attendanceErrorFromMessage('date/time field value out of range')).toEqual({
      code: 'invalid_date',
      status: 400,
    })
    expect(attendanceErrorFromMessage('unexpected boom')).toEqual({
      code: 'server_error',
      status: 500,
    })
  })
})
