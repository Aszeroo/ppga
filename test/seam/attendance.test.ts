import { test, expect } from 'vitest'

import { execSync } from 'node:child_process'

/**
 * TEACH-02 database-seam tests: attendance save/re-save/duplicate/locked
 * behaviour against the REAL local Postgres. Every case runs inside a
 * transaction and ROLLBACK restores the seeded baseline.
 */
const hasLocalStack = (() => {
  try {
    const out = execSync('npx --no-install supabase status', {
      encoding: 'utf8',
      stdio: 'pipe',
    })
    return out.includes('URL') || out.includes('local_testing') || out.includes('supabase')
  } catch {
    return false
  }
})()

const ids = {
  admin: '11111111-1111-1111-1111-111111111111',
  teacher: '22222222-2222-2222-2222-222222222222',
  learner1: '64110001-0001-0001-0001-000100010001',
  learner2: '64110002-0002-0002-0002-000200020002',
}

const sql = (statement: string) =>
  execSync(`docker exec -i supabase_db_ppga psql -U postgres -tA 2>&1`, {
    input: statement,
    encoding: 'utf8',
  })

const teacher = (role = 'teacher', sub = ids.teacher) => `
  SET LOCAL role authenticated;
  SET LOCAL "request.jwt.claims" = '{"role":"${role}","sub":"${sub}"}';`

const createSession = `
  SELECT public.ppg_create_attendance_session(
    '2099-01-15'::date, 'chapter-01', 'Seam test', 'Seam test'
  );`

const sessionId = `(SELECT id FROM public.ppg_attendance_sessions
  WHERE module_key = 'chapter-01' AND session_date = '2099-01-15')`

const rows = (payload: string) => `jsonb_build_array(${payload})`

test(
  'save then re-save: ledger awards are idempotent and xp_total equals the sum',
  { skip: !hasLocalStack },
  () => {
    const row1 = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', true, 'early_bird', true, 'early_submission', true, 'behavior_points', 5
    )`
    const row2 = `jsonb_build_object(
      'learner_id', '${ids.learner2}',
      'present', false, 'early_bird', false, 'early_submission', false, 'behavior_points', 0
    )`
    const out = sql(
      `BEGIN;
        ${teacher()}
        ${createSession}
        SELECT ppg_save_attendance(${sessionId}, ${rows(`${row1}, ${row2}`)});
      ROLLBACK;`,
    )
    expect(out).toContain('"xp_total": 25')

    const resave = sql(
      `BEGIN;
        ${teacher()}
        ${createSession}
        SELECT ppg_save_attendance(${sessionId}, ${rows(`${row1}, ${row2}`)});
        SELECT ppg_save_attendance(${sessionId}, ${rows(`${row1}, ${row2}`)});
        SELECT 'ledger=' || count(*) || '|xp=' || coalesce(sum(amount), 0)
          FROM public.ppg_xp_ledger
         WHERE event_ref = ${sessionId}::text
           AND event_type IN ('attendance_present','attendance_early','early_submission','behavior_award');
      ROLLBACK;`,
    )
    expect(resave).toContain('"xp_total": 25')
    expect(resave).toContain('ledger=4|xp=25')
  },
)

test(
  'behaviour points lock once awarded and a different value is rejected',
  { skip: !hasLocalStack },
  () => {
    const first = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', true, 'early_bird', false, 'early_submission', false, 'behavior_points', 5
    )`
    const raise = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', true, 'early_bird', false, 'early_submission', false, 'behavior_points', 10
    )`
    const after = sql(
      `BEGIN;
        ${teacher()}
        ${createSession}
        SELECT ppg_save_attendance(${sessionId}, ${rows(first)});
        SAVEPOINT s1;
        SELECT ppg_save_attendance(${sessionId}, ${rows(raise)});
        ROLLBACK TO SAVEPOINT s1;
        SELECT 'behavior_amount=' || amount FROM public.ppg_xp_ledger
         WHERE learner_id = '${ids.learner1}' AND event_type = 'behavior_award'
           AND event_ref = ${sessionId}::text;
        SELECT 'record_points=' || behavior_points FROM public.ppg_attendance_records
         WHERE learner_id = '${ids.learner1}' AND session_id = ${sessionId};
      ROLLBACK;`,
    )
    expect(after).toContain('behavior_locked')
    expect(after).toContain('behavior_amount=5')
    expect(after).toContain('record_points=5')
  },
)

test(
  'editing the record off/to absent never revokes already-awarded XP',
  { skip: !hasLocalStack },
  () => {
    const first = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', true, 'early_bird', true, 'early_submission', true, 'behavior_points', 5
    )`
    const absent = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', false, 'early_bird', false, 'early_submission', false, 'behavior_points', 5
    )`
    const out = sql(
      `BEGIN;
        ${teacher()}
        ${createSession}
        SELECT ppg_save_attendance(${sessionId}, ${rows(first)});
        SELECT ppg_save_attendance(${sessionId}, ${rows(absent)});
        SELECT 'xp=' || coalesce(sum(amount), 0) FROM public.ppg_xp_ledger
         WHERE event_ref = ${sessionId}::text
           AND event_type IN ('attendance_present','attendance_early','early_submission','behavior_award');
        SELECT 'record=' || present::text || '|' || behavior_points FROM public.ppg_attendance_records
         WHERE learner_id = '${ids.learner1}' AND session_id = ${sessionId};
      ROLLBACK;`,
    )
    // First save returned 25; the second still reports the ledger total 25.
    expect(out.match(/"xp_total": 25/g)?.length).toBe(2)
    expect(out).toContain('xp=25')
    expect(out).toContain('record=false|5')
  },
)

test(
  'duplicate learner ids in one save are rejected and never award or double-count',
  { skip: !hasLocalStack },
  () => {
    const rowFirst = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', true, 'early_bird', true, 'early_submission', false, 'behavior_points', 5
    )`
    const rowSecond = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', false, 'early_bird', false, 'early_submission', false, 'behavior_points', 10
    )`
    const out = sql(
      `BEGIN;
        ${teacher()}
        ${createSession}
        SAVEPOINT s1;
        SELECT ppg_save_attendance(${sessionId}, ${rows(`${rowFirst}, ${rowSecond}`)});
        ROLLBACK TO SAVEPOINT s1;
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
         WHERE event_ref = ${sessionId}::text;
        SELECT 'records=' || count(*) FROM public.ppg_attendance_records
         WHERE session_id = ${sessionId};
        SELECT 'audit=' || count(*) FROM public.ppg_audit_events
         WHERE action = 'attendance_save' AND target_id = ${sessionId}::text;
      ROLLBACK;`,
    )
    expect(out).toContain('duplicate_learner')
    expect(out).toContain('ledger=0')
    expect(out).toContain('records=0')
    expect(out).toContain('audit=0')
  },
)

test(
  'a learner cannot create or save attendance sessions',
  { skip: !hasLocalStack },
  () => {
    const row = `jsonb_build_object(
      'learner_id', '${ids.learner1}',
      'present', true, 'early_bird', false, 'early_submission', false, 'behavior_points', 0
    )`
    const out = sql(
      `BEGIN;
        ${teacher('teacher')}
        ${createSession}
        ${teacher('learner', ids.learner1)}
        SELECT ppg_save_attendance(${sessionId}, ${rows(row)});
        SAVEPOINT s1;
        SELECT public.ppg_create_attendance_session(
          '2099-01-16'::date, 'chapter-01', 'Seam test', 'Seam test'
        );
      ROLLBACK;`,
    )
    expect(out).toContain('permission_denied')
  },
)
