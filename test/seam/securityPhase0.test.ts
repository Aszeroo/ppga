import { test, expect } from 'vitest'

import { execSync } from 'node:child_process'

/**
 * Phase 0 security seam tests (2026-12-21): role/session authority and
 * direct-write hardening against the REAL local Postgres.
 *
 * Every test is hermetic: owner setup runs inside its transaction and
 * ROLLBACK restores the seeded baseline.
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
  teacher3: '64110003-0003-0003-0003-000300030003',
}

const sql = (statement: string) =>
  execSync(`docker exec -i supabase_db_ppga psql -U postgres -tA 2>&1`, {
    input: statement,
    encoding: 'utf8',
  })

/** A future iat (year 2100) simulates a JWT issued after a revocation. */
const FUTURE_IAT = 4102444800

const claims = (role: string, sub: string, iat?: number) =>
  `SET LOCAL "request.jwt.claims" = '{"role":"${role}","sub":"${sub}"${iat ? `,"iat":${iat}` : ''}}';`

const openSession = (role: string, sub: string, iat?: number) =>
  `SET LOCAL role authenticated; ${claims(role, sub, iat)}`

test(
  'SEC-01: role change syncs profile + auth.users + metadata, revokes the old session, and the new role works after re-login',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        DELETE FROM ppg_audit_events WHERE action = 'role_change' AND target_id = '${ids.learner1}';
        UPDATE ppg_profiles SET role = 'learner', session_revoked_at = NULL WHERE id = '${ids.learner1}';
        UPDATE auth.users SET role = 'learner',
          raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"role":"learner"}'::jsonb
         WHERE id = '${ids.learner1}';
        ${openSession('admin', ids.admin, FUTURE_IAT)}
        SELECT ppg_change_role('teacher'::ppg_role, '${ids.learner1}'::uuid);
        RESET ROLE;
        SELECT 'profile=' || role || '|revoked=' || (session_revoked_at is not null)::text
          FROM ppg_profiles WHERE id = '${ids.learner1}';
        SELECT 'auth=' || role || '|meta=' || (raw_user_meta_data ->> 'role')
          FROM auth.users WHERE id = '${ids.learner1}';
        SELECT 'audit=' || count(*) || '|' || min(details ->> 'sessions_revoked')
          FROM ppg_audit_events
         WHERE action = 'role_change' AND target_id = '${ids.learner1}';
        ${openSession('learner', ids.learner1, 1)}
        SELECT 'old_role=' || ppg_caller_role() || '|old_valid=' || ppg_session_valid()::text;
        SELECT 'old_own=' || count(*) FROM ppg_profiles WHERE id = auth.uid();
        ${claims('teacher', ids.learner1, FUTURE_IAT)}
        SELECT 'new_role=' || ppg_caller_role() || '|new_valid=' || ppg_session_valid()::text;
        SELECT 'new_all=' || (count(*) >= 5)::text FROM ppg_profiles;
      ROLLBACK;`,
    )
    expect(out).toContain('profile=teacher|revoked=true')
    expect(out).toContain('auth=teacher|meta=teacher')
    expect(out).toContain('audit=1|true')
    expect(out).toContain('old_role=none|old_valid=false')
    expect(out).toContain('old_own=0')
    expect(out).toContain('new_role=teacher|new_valid=true')
    expect(out).toContain('new_all=true')
  },
)

test(
  'SEC-01: the profile role is authoritative even when the JWT still claims admin (demotion denies RPC and RLS writes)',
  { skip: !hasLocalStack },
  () => {
    const rls = sql(
      `BEGIN;
        UPDATE ppg_profiles SET role = 'learner' WHERE id = '${ids.admin}';
        ${openSession('admin', ids.admin, FUTURE_IAT)}
        SELECT 'caller=' || ppg_caller_role();
        UPDATE ppg_modules SET publication_state = publication_state WHERE true;
      ROLLBACK;`,
    )
    expect(rls).toContain('caller=learner')
    expect(rls).toContain('UPDATE 0')

    const rpc = sql(
      `BEGIN;
        UPDATE ppg_profiles SET role = 'learner' WHERE id = '${ids.admin}';
        ${openSession('admin', ids.admin, FUTURE_IAT)}
        SELECT * FROM ppg_admin_audit_list(5);
      ROLLBACK;`,
    )
    expect(rpc).toContain('permission_denied')
  },
)

test(
  'SEC-01: an admin cannot change their own role (self_change_denied)',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        ${openSession('admin', ids.admin, FUTURE_IAT)}
        SELECT ppg_change_role('learner'::ppg_role, '${ids.admin}'::uuid);
      ROLLBACK;`,
    )
    expect(out).toContain('self_change_denied')
    const role = sql(
      `SELECT 'role=' || role FROM ppg_profiles WHERE id = '${ids.admin}';`,
    )
    expect(role).toContain('role=admin')
  },
)

test(
  'SEC-02: the must-change flag clear RPC is service-role-only and clears only the target row',
  { skip: !hasLocalStack },
  () => {
    const denied = sql(
      `BEGIN;
        UPDATE ppg_profiles SET must_change_password = true WHERE id = '${ids.learner1}';
        ${openSession('learner', ids.learner1, FUTURE_IAT)}
        SELECT ppg_clear_must_change_password('${ids.learner1}'::uuid);
      ROLLBACK;`,
    )
    expect(denied).toContain('permission denied')

    const out = sql(
      `BEGIN;
        UPDATE ppg_profiles SET must_change_password = true
         WHERE id IN ('${ids.learner1}', '${ids.learner2}');
        SET LOCAL role service_role;
        SELECT 'cleared=' || ppg_clear_must_change_password('${ids.learner1}'::uuid)::text;
        RESET ROLE;
        SELECT 'own=' || must_change_password::text FROM ppg_profiles WHERE id = '${ids.learner1}';
        SELECT 'other=' || must_change_password::text FROM ppg_profiles WHERE id = '${ids.learner2}';
      ROLLBACK;`,
    )
    expect(out).toContain('cleared=true')
    expect(out).toContain('own=false')
    expect(out).toContain('other=true')
  },
)

test(
  'SEC-03: learners cannot directly INSERT audit events or research response rows',
  { skip: !hasLocalStack },
  () => {
    const learner = openSession('learner', ids.learner1, FUTURE_IAT)
    const denied = (statement: string) =>
      sql(`BEGIN; ${learner} ${statement}; ROLLBACK;`)

    expect(
      denied(
        `INSERT INTO ppg_audit_events (action, target_type, target_id)
         VALUES ('forged', 'x', 'y')`,
      ),
    ).toContain('violates row-level security policy')

    expect(
      denied(
        `INSERT INTO ppg_pretest_responses
           (learner_id, instrument_version, language, score, submitted_at)
         VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th', 50, now())`,
      ),
    ).toContain('violates row-level security policy')

    expect(
      denied(
        `INSERT INTO ppg_posttest_responses
           (learner_id, instrument_version, language, score, submitted_at)
         VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th', 50, now())`,
      ),
    ).toContain('violates row-level security policy')

    expect(
      denied(
        `INSERT INTO ppg_survey_responses
           (learner_id, instrument_version, language, submitted_at)
         VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th', now())`,
      ),
    ).toContain('violates row-level security policy')
  },
)

test(
  'SEC-03: direct response UPDATE is denied while the definer autosave still works',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        DELETE FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}';
        INSERT INTO ppg_pretest_responses (learner_id, instrument_version, language)
        VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th');
        ${openSession('learner', ids.learner1, FUTURE_IAT)}
        UPDATE ppg_pretest_responses
           SET score = 99, submitted_at = now()
         WHERE learner_id = '${ids.learner1}'::uuid;
        SELECT ppg_prettest_upsert('{"item_1":"A"}'::jsonb);
        RESET ROLE;
        SELECT 'score_null=' || (score is null)::text ||
               '|submitted_null=' || (submitted_at is null)::text ||
               '|autosave=' || (autosave_state ->> 'item_1')
          FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}'::uuid;
      ROLLBACK;`,
    )
    expect(out).toContain('score_null=true|submitted_null=true|autosave=A')
  },
)

test(
  'SEC-05: staff password reset bumps session_revoked_at so the old access JWT is rejected immediately',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        DELETE FROM ppg_audit_events WHERE action = 'student_password_reset' AND target_id = '64110001';
        UPDATE ppg_profiles SET must_change_password = true, session_revoked_at = NULL
         WHERE id = '${ids.learner1}';
        DELETE FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}';
        INSERT INTO ppg_pretest_responses (learner_id, instrument_version, language)
        VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th');
        SELECT ppg_student_reset_sessions_and_audit(
          '${ids.admin}'::uuid, '${ids.learner1}'::uuid, '64110001', 'Learner One');
        SELECT 'revoked=' || (session_revoked_at is not null)::text
          FROM ppg_profiles WHERE id = '${ids.learner1}';
        SELECT 'audit=' || count(*) || '|' || min(details ->> 'sessions_revoked')
          FROM ppg_audit_events
         WHERE action = 'student_password_reset' AND target_id = '64110001';
        ${openSession('learner', ids.learner1, 1)}
        SELECT 'old_role=' || ppg_caller_role() || '|old_valid=' || ppg_session_valid()::text;
        SELECT 'old_rows=' || count(*) FROM ppg_pretest_responses WHERE learner_id = auth.uid();
        ${claims('learner', ids.learner1, FUTURE_IAT)}
        SELECT 'new_role=' || ppg_caller_role() || '|new_valid=' || ppg_session_valid()::text;
      ROLLBACK;`,
    )
    expect(out).toContain('revoked=true')
    expect(out).toContain('audit=1|true')
    expect(out).toContain('old_role=none|old_valid=false')
    expect(out).toContain('old_rows=0')
    expect(out).toContain('new_role=learner|new_valid=true')
  },
)

test(
  'SEC-05: a revoked learner session cannot submit the Pre-Test (PL/pgSQL gate fails closed)',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        UPDATE ppg_profiles SET consent = true, prettest_unlocked_override = false,
          session_revoked_at = now() WHERE id = '${ids.learner1}';
        DELETE FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}';
        INSERT INTO ppg_pretest_responses (learner_id, instrument_version, language)
        VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th');
        ${openSession('learner', ids.learner1, 1)}
        SELECT ppg_prettest_submit('{"item_1":"A"}'::jsonb);
      ROLLBACK;`,
    )
    expect(out).toContain('permission_denied')
  },
)

test(
  'SEC-01: admin demotion by another admin denies the old admin JWT immediately',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        DELETE FROM ppg_audit_events WHERE action = 'role_change';
        UPDATE ppg_profiles SET role = 'teacher', session_revoked_at = NULL WHERE id = '${ids.teacher3}';
        UPDATE auth.users SET role = 'teacher',
          raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"role":"teacher"}'::jsonb
         WHERE id = '${ids.teacher3}';
        ${openSession('admin', ids.admin, FUTURE_IAT)}
        SELECT ppg_change_role('admin'::ppg_role, '${ids.teacher3}'::uuid);
        ${claims('admin', ids.teacher3, FUTURE_IAT)}
        SELECT 'promoted=' || ppg_caller_role();
        SELECT 'list=' || (count(*) >= 5)::text FROM ppg_admin_users_list(0);
        ${claims('admin', ids.admin, FUTURE_IAT)}
        SELECT ppg_change_role('learner'::ppg_role, '${ids.teacher3}'::uuid);
        ${claims('admin', ids.teacher3, 1)}
        SELECT 'old_admin_role=' || ppg_caller_role() || '|old_valid=' || ppg_session_valid()::text;
        ${claims('learner', ids.teacher3, FUTURE_IAT)}
        SELECT 'new_role=' || ppg_caller_role() || '|new_valid=' || ppg_session_valid()::text;
        SELECT * FROM ppg_admin_users_list(0);
      ROLLBACK;`,
    )
    expect(out).toContain('promoted=admin')
    expect(out).toContain('list=true')
    expect(out).toContain('old_admin_role=none|old_valid=false')
    expect(out).toContain('new_role=learner|new_valid=true')
    expect(out).toContain('permission_denied')
  },
)

const stateLine = (label: string) =>
  `SELECT '${label}=' ||
          coalesce(s->>'active', 'null') || '|' ||
          coalesce(s->>'role', 'null') || '|' ||
          coalesce(s->>'must_change_password', 'null') || '|' ||
          coalesce(s->>'consent', 'null') || '|' ||
          coalesce(s->>'override', 'null') || '|' ||
          coalesce(s->>'submitted', 'null')
     FROM (SELECT ppg_session_state() s) q;`

test(
  'LEARN-01: ppg_session_state returns fresh consent/override/submitted state in one call',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        DELETE FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}';
        UPDATE ppg_profiles
           SET role = 'learner', must_change_password = true, consent = true,
               prettest_unlocked_override = false, session_revoked_at = NULL
         WHERE id = '${ids.learner1}';
        ${openSession('learner', ids.learner1, FUTURE_IAT)}
        ${stateLine('s1')}
        RESET ROLE;
        UPDATE ppg_profiles
           SET must_change_password = false, consent = false,
               prettest_unlocked_override = true
         WHERE id = '${ids.learner1}';
        INSERT INTO ppg_pretest_responses
          (learner_id, instrument_version, language, submitted_at, score)
        VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th', now(), 1);
        ${openSession('learner', ids.learner1, FUTURE_IAT)}
        ${stateLine('s2')}
      ROLLBACK;`,
    )
    expect(out).toContain('s1=true|learner|true|true|false|false')
    expect(out).toContain('s2=true|learner|false|false|true|true')
  },
)

test(
  'LEARN-01: ppg_session_state fails closed for a revoked session and leaks no gate flags',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        DELETE FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}';
        INSERT INTO ppg_pretest_responses
          (learner_id, instrument_version, language, submitted_at, score)
        VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th', now(), 1);
        UPDATE ppg_profiles
           SET role = 'learner', must_change_password = true, consent = true,
               prettest_unlocked_override = true, session_revoked_at = now()
         WHERE id = '${ids.learner1}';
        ${openSession('learner', ids.learner1, 1)}
        ${stateLine('revoked')}
      ROLLBACK;`,
    )
    expect(out).toContain('revoked=false|none|false|false|false|false')
  },
)

test(
  'LEARN-01: ppg_session_state is inert for service_role and denied for anon',
  { skip: !hasLocalStack },
  () => {
    const service = sql(
      `BEGIN;
        DELETE FROM ppg_pretest_responses WHERE learner_id = '${ids.learner1}';
        INSERT INTO ppg_pretest_responses
          (learner_id, instrument_version, language, submitted_at, score)
        VALUES ('${ids.learner1}'::uuid, '2026.09.1', 'th', now(), 1);
        UPDATE ppg_profiles
           SET must_change_password = true, consent = true, prettest_unlocked_override = true
         WHERE id = '${ids.learner1}';
        SET LOCAL role service_role;
        SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';
        ${stateLine('svc')}
      ROLLBACK;`,
    )
    expect(service).toContain('svc=false|service_role|false|false|false|false')

    const anon = sql(
      `BEGIN;
        SET LOCAL role anon;
        SET LOCAL "request.jwt.claims" = '{"role":"anon"}';
        SELECT ppg_session_state();
      ROLLBACK;`,
    )
    expect(anon).toContain('permission denied')
  },
)
