import { test, expect } from 'vitest'

import { execSync } from 'node:child_process'

/**
 * QA hardening seam tests (Phase 0 follow-up migration 20261222000200):
 * signup metadata cannot escalate, revoked sessions fail closed on learner
 * reads, reward helpers/answer-key columns are closed, direct submission
 * writes and storage reads follow the active profile role.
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
  teacher3: '64110003-0003-0003-0003-000300030003',
  learner1: '64110001-0001-0001-0001-000100010001',
  learner2: '64110002-0002-0002-0002-000200020002',
  tempUser: '99999999-9999-4999-8999-999999999999',
}

const FUTURE_IAT = 4102444800

const sql = (statement: string) =>
  execSync(`docker exec -i supabase_db_ppga psql -U postgres -tA 2>&1`, {
    input: statement,
    encoding: 'utf8',
  })

const claims = (role: string, sub?: string, iat?: number) =>
  `SET LOCAL "request.jwt.claims" = '${JSON.stringify({
    role,
    ...(sub ? { sub } : {}),
    ...(iat !== undefined ? { iat } : {}),
  })}';`

const asRole = (role: string, sub?: string, iat?: number) =>
  `SET LOCAL role authenticated; ${claims(role, sub, iat)}`

const insertTempAuthUser = (metadata: string) => `
  INSERT INTO auth.users (
    id, instance_id, role, aud, email, email_confirmed_at,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    raw_user_meta_data, encrypted_password, raw_app_meta_data, created_at, updated_at
  ) VALUES (
    '${ids.tempUser}', '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'qa-temp@ppga.local', now(),
    '', '', '', '',
    '${metadata}'::jsonb,
    '$2b$10$VzQdKrz3ofDl5qOtIPM2FOqVndGoxGW0w06ZZYkQPT/BDF/8rLbja',
    '{"provider":"email","providers":["email"]}'::jsonb, now(), now()
  );`

test(
  'Signup metadata cannot set role/consent/override/must_change_password; finalize sets the learner flag',
  { skip: !hasLocalStack },
  () => {
    const signup = sql(
      `BEGIN;
        ${insertTempAuthUser('{"student_id":"990001","full_name":"QA Temp","role":"admin","consent":true,"prettest_unlocked_override":true,"must_change_password":false}')}
        RESET ROLE;
        SELECT 'profile=' || role || '|consent=' || consent || '|override=' ||
               prettest_unlocked_override || '|mcp=' || must_change_password
          FROM ppg_profiles WHERE id = '${ids.tempUser}';
      ROLLBACK;`,
    )
    expect(signup).toContain('profile=learner|consent=false|override=false|mcp=false')

    const finalized = sql(
      `BEGIN;
        ${insertTempAuthUser('{"student_id":"990001","full_name":"QA Temp","role":"admin"}')}
        ${asRole('admin', ids.admin, FUTURE_IAT)}
        SELECT ppg_provision_finalize('${ids.tempUser}'::uuid, '990001', 'QA Temp', 'created');
        RESET ROLE;
        SELECT 'profile=' || role || '|mcp=' || must_change_password
          FROM ppg_profiles WHERE id = '${ids.tempUser}';
        SELECT 'auth=' || role FROM auth.users WHERE id = '${ids.tempUser}';
      ROLLBACK;`,
    )
    expect(finalized).toContain('profile=learner|mcp=true')
    expect(finalized).toContain('auth=learner')
  },
)

test(
  'Revoked learner session gets no content, Final Test state, XP, leaderboard, badge or rubric data',
  { skip: !hasLocalStack },
  () => {
    const reads = sql(
      `BEGIN;
        UPDATE ppg_profiles SET consent = true, prettest_unlocked_override = false,
          session_revoked_at = date_trunc('second', now()) WHERE id = '${ids.learner1}';
        DELETE FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}';
        INSERT INTO ppg_pretest_responses (learner_id, instrument_version, language)
        VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th');
        ${asRole('learner', ids.learner1, 1)}
        SELECT 'lessons=' || coalesce(ppg_module_lessons('chapter-01')::text, 'null');
        SELECT 'steps=' || coalesce(ppg_lesson_steps('chapter-01-lesson-01')::text, 'null');
        SELECT 'map=' || coalesce(ppg_course_map()::text, 'null');
        SELECT 'xp=' || coalesce((SELECT ppg_xp_summary()::text), 'null');
        SELECT 'board=' || coalesce((SELECT ppg_xp_leaderboard()::text), 'null');
        SELECT 'rubric=' || coalesce(ppg_read_rubric_criteria()::text, 'null');
        SELECT 'has_badges=' || (ppg_badge_gallery()::text LIKE '%badge_key%')::text;
      ROLLBACK;`,
    )
    expect(reads).toContain('lessons=[]')
    expect(reads).toContain('steps=[]')
    expect(reads).toContain('map=null')
    expect(reads).toContain('xp=null')
    expect(reads).toContain('board=null')
    expect(reads).toContain('rubric=null')
    expect(reads).toContain('has_badges=false')

    const state = sql(
      `BEGIN;
        UPDATE ppg_profiles SET session_revoked_at = date_trunc('second', now())
         WHERE id = '${ids.learner1}';
        ${asRole('learner', ids.learner1, 1)}
        SELECT ppg_final_test_state('${ids.learner1}'::uuid);
      ROLLBACK;`,
    )
    expect(state).toContain('permission_denied')
  },
)

test(
  'Strict revocation boundary and subject-less non-service tokens fail closed',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        UPDATE ppg_profiles SET session_revoked_at = to_timestamp(4100000000)
         WHERE id = '${ids.learner1}';
        ${asRole('learner', ids.learner1, 4100000000)}
        SELECT 'same_second=' || ppg_caller_role();
        ${claims('learner', ids.learner1, 4100000001)}
        SELECT 'next_second=' || ppg_caller_role();
        ${asRole('admin')}
        SELECT 'no_sub=' || ppg_caller_role();
      ROLLBACK;`,
    )
    expect(out).toContain('same_second=none')
    expect(out).toContain('next_second=learner')
    expect(out).toContain('no_sub=none')
  },
)

test(
  'Reward helpers and answer-key columns are closed to authenticated learners',
  { skip: !hasLocalStack },
  () => {
    const grant = sql(
      `BEGIN;
        ${asRole('learner', ids.learner1, FUTURE_IAT)}
        SELECT ppg_grant_chapter_rewards('${ids.learner1}'::uuid, 'chapter-01', 10, 10);
      ROLLBACK;`,
    )
    expect(grant).toContain('permission denied')

    const key = sql(
      `BEGIN;
        UPDATE ppg_profiles SET consent = true, prettest_unlocked_override = true,
          session_revoked_at = NULL WHERE id = '${ids.learner1}';
        ${asRole('learner', ids.learner1, FUTURE_IAT)}
        SELECT is_correct FROM ppg_knowledge_mission_questions LIMIT 1;
      ROLLBACK;`,
    )
    expect(key).toContain('permission denied')

    const safe = sql(
      `BEGIN;
        UPDATE ppg_profiles SET consent = true, prettest_unlocked_override = true,
          session_revoked_at = NULL WHERE id = '${ids.learner1}';
        ${asRole('learner', ids.learner1, FUTURE_IAT)}
        SELECT 'prompts=' || count(*) FROM ppg_knowledge_mission_questions;
      ROLLBACK;`,
    )
    expect(safe).toContain('prompts=18')
  },
)

test(
  'Direct learner submission INSERT and revoked storage reads are denied',
  { skip: !hasLocalStack },
  () => {
    const insert = sql(
      `BEGIN;
        ${asRole('learner', ids.learner1, FUTURE_IAT)}
        INSERT INTO ppg_submissions
          (learner_id, mission_id, submission_seq, storage_path, file_magic, file_size, reflection, status)
        VALUES ('${ids.learner1}', 'module-08', 1,
          'submissions/${ids.learner1}/module-08/1', 'pptx', 1000, 'qa', 'in_progress');
      ROLLBACK;`,
    )
    expect(insert).toContain('violates row-level security policy')

    const storage = sql(
      `BEGIN;
        INSERT INTO storage.objects (bucket_id, name, owner, metadata)
        VALUES ('ppg-submissions', 'submissions/${ids.learner1}/module-08/qa-probe', '${ids.learner1}', '{}'::jsonb);
        UPDATE ppg_profiles SET role = 'learner', session_revoked_at = date_trunc('second', now())
         WHERE id = '${ids.teacher3}';
        ${asRole('teacher', ids.teacher3, 1)}
        SELECT 'storage=' || count(*) FROM storage.objects
         WHERE bucket_id = 'ppg-submissions' AND name = 'submissions/${ids.learner1}/module-08/qa-probe';
      ROLLBACK;`,
    )
    expect(storage).toContain('storage=0')
  },
)
