import { test, expect } from 'vitest'

import { execSync } from 'node:child_process'

/**
 * LEARN-05 (D2) DB seam: `ppg_mark_lesson_read` enforces the completed-lesson
 * rule directly (a learner can call the RPC through PostgREST without the
 * Next route). Existing rows remain idempotent; new claims on completed
 * chapters are rejected; in-progress chapters still award +20 once.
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

const learner = '64110001-0001-0001-0001-000100010001'

const sql = (statement: string) =>
  execSync(`docker exec -i supabase_db_ppga psql -U postgres -tA 2>&1`, {
    input: statement,
    encoding: 'utf8',
  })

const ownerSetup = `
  UPDATE ppg_profiles SET consent = true, prettest_unlocked_override = false,
    session_revoked_at = NULL WHERE id = '${learner}';
  DELETE FROM ppg_pretest_responses WHERE learner_id = '${learner}';
  INSERT INTO ppg_pretest_responses (learner_id, instrument_version, language, submitted_at)
  VALUES ('${learner}', '2026.09.1', 'th', now());
  DELETE FROM ppg_xp_ledger WHERE learner_id = '${learner}' AND event_type = 'lesson_read';
  DELETE FROM ppg_chapter_test_attempts WHERE learner_id = '${learner}' AND chapter_key = 'chapter-01';`

const learnerClaims = `
  SET LOCAL role authenticated;
  SET LOCAL "request.jwt.claims" = '{"role":"learner","sub":"${learner}","iat":4102444800}';`

const completeChapter = `
  INSERT INTO ppg_chapter_test_attempts
    (learner_id, chapter_key, phase, attempt_seq, language, answers, score, item_count, submitted_at)
  VALUES ('${learner}', 'chapter-01', 'post', 1, 'th', '{}'::jsonb, 10, 10, now());`

test(
  'Completed chapter: a new lesson-read claim is rejected even through the RPC directly',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        ${ownerSetup}
        ${completeChapter}
        ${learnerClaims}
        SELECT ppg_mark_lesson_read('chapter-01-lesson-01');
        ROLLBACK;`,
    )
    expect(out).toContain('lesson_completed')

    const ledger = sql(
      `BEGIN;
        ${ownerSetup}
        ${completeChapter}
        SELECT 'rows=' || count(*) FROM ppg_xp_ledger
         WHERE learner_id = '${learner}' AND event_type = 'lesson_read' AND event_ref = 'chapter-01-lesson-01';
      ROLLBACK;`,
    )
    expect(ledger).toContain('rows=0')
  },
)

test(
  'Completed chapter with an existing lesson_read row still returns already=true',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        ${ownerSetup}
        ${completeChapter}
        INSERT INTO ppg_xp_ledger (learner_id, event_type, event_ref, amount)
        VALUES ('${learner}', 'lesson_read', 'chapter-01-lesson-01', 20);
        ${learnerClaims}
        SELECT ppg_mark_lesson_read('chapter-01-lesson-01')::text;
      ROLLBACK;`,
    )
    expect(out).toContain('"already": true')
    expect(out).not.toContain('lesson_completed')
  },
)

test(
  'In-progress chapter: a new claim awards +20 once and replay returns already=true',
  { skip: !hasLocalStack },
  () => {
    const out = sql(
      `BEGIN;
        ${ownerSetup}
        ${learnerClaims}
        SELECT ppg_mark_lesson_read('chapter-01-lesson-01')::text;
        SELECT ppg_mark_lesson_read('chapter-01-lesson-01')::text;
        RESET ROLE;
        SELECT 'rows=' || count(*) FROM ppg_xp_ledger
         WHERE learner_id = '${learner}' AND event_type = 'lesson_read' AND event_ref = 'chapter-01-lesson-01';
      ROLLBACK;`,
    )
    expect(out).toContain('"awarded": true')
    expect(out).toContain('"already": true')
    expect(out).toContain('rows=1')
  },
)
