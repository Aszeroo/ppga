import { test, expect } from 'vitest'

import { execSync } from 'node:child_process'

/**
 * Learning Arcade admin-only preview database-seam tests: exercised against
 * the REAL local Postgres in hermetic BEGIN/ROLLBACK transactions (owner setup,
 * then `SET LOCAL role authenticated` + `request.jwt.claims`).
 *
 * Covers the four `ppg_game_admin_*` RPCs: admin catalog lists draft +
 * published (not archived) ordered by order_index without stats; admin
 * start/check/submit allow draft or published games independent of the learner
 * gate, chapter publication, course active flag and chapter unlock; teacher,
 * learner, revoked and subject-less callers are denied; start never leaks
 * answer keys/explanations; check/submit mirror the learner validation and
 * scoring with the preview reward and NO attempt/ledger/reward writes; the
 * execute privileges are authenticated-only; the learner catalog/start/
 * check/submit paths still expose only published + available games.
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

const GAME = {
  textDoctor: 'chapter-04-text-doctor',
  chartMatch: 'chapter-06-chart-match',
  timingDirector: 'chapter-08-timing-director',
  storyOrder: 'chapter-01-slide-storyline',
  ribbonRush: 'chapter-03-ribbon-rush',
} as const

const CORRECT = {
  textDoctor: {
    '1': 'z1=c|z2=e',
    '2': 'z1=b|z2=c',
    '3': 'z1=c|z2=e',
    '4': 'z1=b|z2=d',
    '5': 'z1=a|z2=c',
    '6': 'z1=a|z2=c',
  },
  chartMatch: {
    '1': 'type=line|elements=axis_titles+title',
    '2': 'type=pie|elements=legend+title',
    '3': 'type=column|elements=data_labels+title',
    '4': 'type=scatter|elements=axis_titles+title',
    '5': 'type=line|elements=',
    '6': 'type=pie|elements=data_labels+legend+title',
  },
  timingDirector: {
    '1': 's1=fade_in|s2=pulse|s3=exit_zoom',
    '2': 's1=transition_fade|s2=transition_wipe|s3=transition_zoom',
    '3': 's1=motion_path|s2=trigger_pop|s3=pulse',
    '4': 's1=chart_by_series|s2=chart_as_one|s3=fade_in',
    '5': 's1=smartart_wipe|s2=smartart_one_by_one|s3=pulse',
    '6': 's1=audio_pop|s2=video_trigger_fade|s3=slide_exit',
  },
  storyOrder: {
    '1': 's1=opening|s2=problem|s3=evidence|s4=solution|s5=closing',
    '2': 's1=audience|s2=goal|s3=content|s4=check',
    '3': 's1=cover|s2=purpose|s3=outline|s4=details|s5=wrapup',
    '4': 's1=goal|s2=data|s3=tool|s4=design|s5=rehearse',
    '5': 's1=background|s2=type|s3=image|s4=amount',
    '6': 's1=structure|s2=detail|s3=media|s4=rehearse|s5=present',
  },
  ribbonRush: {
    '1': 'pick=table',
    '2': 'pick=slide_sorter',
    '3': 'pick=from_beginning',
    '4': 'pick=slide_master',
    '5': 'pick=save_as',
    '6': 'pick=ribbon',
  },
} as const

const DRAFT_KEY = 'preview-draft-chart'
const DRAFT_SINGLE_KEY = 'preview-draft-single'
const EMPTY_KEY = 'preview-draft-empty'
const ARCHIVED_KEY = 'preview-archived-game'
const UNSUPPORTED_KEY = 'preview-draft-branch'

const DRAFT_PAYLOAD = JSON.stringify({
  kind: 'chart_lab',
  story_th: 'Story',
  title_th: 'Title',
  axis_x_th: 'X',
  axis_y_th: 'Y',
  legend_th: 'Legend',
  data: { labels: ['A'], values: [1] },
  chartOptions: [
    { key: 'pie', label_th: 'pie' },
    { key: 'column', label_th: 'column' },
    { key: 'line', label_th: 'line' },
    { key: 'scatter', label_th: 'scatter' },
  ],
  elementOptions: [
    { key: 'title', label_th: 'title' },
    { key: 'legend', label_th: 'legend' },
    { key: 'data_labels', label_th: 'data labels' },
    { key: 'axis_titles', label_th: 'axis titles' },
  ],
})

const sql = (statement: string) =>
  execSync(`docker exec -i supabase_db_ppga psql -U postgres -tA 2>&1`, {
    input: statement,
    encoding: 'utf8',
  })

const asRole = (role: string, sub: string | null) =>
  `SET LOCAL role authenticated; SET LOCAL "request.jwt.claims" = '${
    sub === null ? `{"role":"${role}"}` : `{"role":"${role}","sub":"${sub}"}`
  }';`

const gateOpen = (learnerId: string) => `
  UPDATE public.ppg_profiles SET consent = true, prettest_unlocked_override = false, session_revoked_at = null
   WHERE id = '${learnerId}';
  DELETE FROM public.ppg_pretest_responses WHERE learner_id = '${learnerId}';
  INSERT INTO public.ppg_pretest_responses (learner_id, instrument_version, language, answers, submitted_at)
  VALUES ('${learnerId}', '2026.09.1', 'th', '{"item_1":"A"}'::jsonb, now());
  DELETE FROM public.ppg_game_attempts WHERE learner_id = '${learnerId}';
  DELETE FROM public.ppg_xp_ledger WHERE learner_id = '${learnerId}' AND event_type = 'game_clear';`

const answersLit = (answers: Record<string, string>) =>
  `'${JSON.stringify(answers)}'::jsonb`

const lineValue = (out: string, label: string) => {
  const prefix = `${label}=`
  const line = out.split('\n').find((entry) => entry.startsWith(prefix))
  return line ? line.slice(prefix.length).trim() : ''
}

const jsonProbe = (out: string, label: string) => JSON.parse(lineValue(out, label))

const adminSubmit = (
  label: string,
  gameKey: string,
  answers: Record<string, string>,
  opts: { mode?: string; duration?: number } = {},
) =>
  `SELECT '${label}=' || ppg_game_admin_submit('${gameKey}', ${answersLit(answers)}, '${
    opts.mode ?? 'practice'
  }', ${opts.duration === undefined ? 'null' : opts.duration})::text;`

const adminCheck = (label: string, gameKey: string, orderIndex: number, answer: string) =>
  `SELECT '${label}=' || ppg_game_admin_check_item('${gameKey}', ${orderIndex}, '${answer}')::text;`

const seedPreviewFixtures = `
  INSERT INTO public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) VALUES
    ('${DRAFT_KEY}', 'chapter-06', 'chart_lab', 'Draft Chart', 'Draft chart preview', 'draft', 0, '{}'::jsonb),
    ('${DRAFT_SINGLE_KEY}', 'chapter-06', 'chart_lab', 'Single Draft', 'Single item draft', 'draft', 0, '{}'::jsonb),
    ('${EMPTY_KEY}', 'chapter-06', 'chart_lab', 'Empty Draft', 'No items draft', 'draft', 0, '{}'::jsonb),
    ('${ARCHIVED_KEY}', 'chapter-06', 'chart_lab', 'Archived', 'Archived game', 'archived', 0, '{}'::jsonb),
    ('${UNSUPPORTED_KEY}', 'chapter-06', 'scenario_branch', 'Branch Draft', 'Unsupported template', 'draft', 0, '{}'::jsonb);
  INSERT INTO public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) VALUES
    ('${DRAFT_KEY}', 1, 'Pick the chart', '${DRAFT_PAYLOAD.replace(/'/g, "''")}'::jsonb, 'type=line|elements=', 'SECRET_EXPLANATION_ONE'),
    ('${DRAFT_KEY}', 2, 'Pick again', '${DRAFT_PAYLOAD.replace(/'/g, "''")}'::jsonb, 'type=pie|elements=legend', 'SECRET_EXPLANATION_TWO'),
    ('${DRAFT_SINGLE_KEY}', 1, 'Single pick', '${DRAFT_PAYLOAD.replace(/'/g, "''")}'::jsonb, 'type=line|elements=', 'SECRET_SINGLE'),
    ('${ARCHIVED_KEY}', 1, 'Archived pick', '${DRAFT_PAYLOAD.replace(/'/g, "''")}'::jsonb, 'type=line|elements=', 'Archived explanation'),
    ('${UNSUPPORTED_KEY}', 1, 'Branch pick', '{"kind":"scenario_branch"}'::jsonb, 'pick=alpha', 'Branch explanation');
`

test(
  'Admin catalog: draft + published (not archived), ordered by order_index, catalog columns only, admin-only',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        INSERT INTO public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config)
        VALUES ('preview-published-first', 'chapter-06', 'chart_lab', 'Pub First', 'Published at order 0', 'published', 0, '{}'::jsonb);
        ${asRole('admin', ids.admin)}
        SELECT 'cat=' || ppg_game_admin_catalog()::text;
        SAVEPOINT sp_teacher;
        RESET ROLE;
        ${asRole('teacher', ids.teacher)}
        SELECT ppg_game_admin_catalog();
        ROLLBACK TO SAVEPOINT sp_teacher;
        SAVEPOINT sp_learner;
        RESET ROLE;
        ${asRole('learner', ids.learner1)}
        SELECT ppg_game_admin_catalog();
        ROLLBACK TO SAVEPOINT sp_learner;
        SAVEPOINT sp_subjectless;
        RESET ROLE;
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"admin"}';
        SELECT ppg_game_admin_catalog();
        ROLLBACK TO SAVEPOINT sp_subjectless;
        SAVEPOINT sp_revoked;
        RESET ROLE;
        UPDATE public.ppg_profiles SET session_revoked_at = date_trunc('second', now()) WHERE id = '${ids.admin}';
        ${asRole('admin', ids.admin)}
        SELECT ppg_game_admin_catalog();
        ROLLBACK TO SAVEPOINT sp_revoked;
      ROLLBACK;`,
    )
    const rows = jsonProbe(out, 'cat') as Array<Record<string, unknown>>
    expect(Array.isArray(rows)).toBe(true)
    const keys = rows.map((row) => row.game_key)
    expect(keys).toContain(DRAFT_KEY)
    expect(keys).toContain(EMPTY_KEY)
    expect(keys).toContain(UNSUPPORTED_KEY)
    expect(keys).toContain('preview-published-first')
    expect(keys).toContain(GAME.chartMatch)
    expect(keys).not.toContain(ARCHIVED_KEY)

    // Every row has exactly the six catalog columns and no stats/answer data.
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual([
        'chapter_key',
        'description_th',
        'game_key',
        'publication_state',
        'template',
        'title_th',
      ])
      expect(['draft', 'published']).toContain(row.publication_state)
      expect(row).not.toHaveProperty('best')
      expect(row).not.toHaveProperty('attempts')
      expect(row).not.toHaveProperty('cleared')
    }

    // Ordering is order_index asc (game_key tie-break): all order-0 preview
    // rows come first in game_key order, then the seeded games at order 1..9.
    expect(keys.slice(0, 5)).toEqual([
      'preview-draft-branch',
      'preview-draft-chart',
      'preview-draft-empty',
      'preview-draft-single',
      'preview-published-first',
    ])
    expect(keys[5]).toBe(GAME.textDoctor)

    // Non-admin callers raise permission_denied.
    expect(out.split('permission_denied').length - 1).toBeGreaterThanOrEqual(4)
    expect(out).toContain('ppg_game_admin_catalog is admin-only')
  },
)

test(
  'Admin catalog includes an empty draft game; archived games are excluded everywhere',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        ${asRole('admin', ids.admin)}
        SELECT 'has_empty=' || (exists (
          SELECT 1 FROM jsonb_array_elements(ppg_game_admin_catalog()) e
           WHERE e ->> 'game_key' = '${EMPTY_KEY}'
        ))::text;
        SELECT 'has_archived=' || (exists (
          SELECT 1 FROM jsonb_array_elements(ppg_game_admin_catalog()) e
           WHERE e ->> 'game_key' = '${ARCHIVED_KEY}'
        ))::text;
        SELECT 'start_archived=' || ppg_game_admin_start('${ARCHIVED_KEY}')::text;
        SELECT 'start_unknown=' || ppg_game_admin_start('preview-missing-game')::text;
        SELECT 'start_invalid=' || ppg_game_admin_start('bad key')::text;
        SELECT 'start_empty=' || ppg_game_admin_start('${EMPTY_KEY}')::text;
        SELECT 'check_archived=' || ppg_game_admin_check_item('${ARCHIVED_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'check_unknown=' || ppg_game_admin_check_item('preview-missing-game', 1, 'type=line|elements=')::text;
        SELECT 'check_empty=' || ppg_game_admin_check_item('${EMPTY_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'submit_archived=' || ppg_game_admin_submit('${ARCHIVED_KEY}', '{"1":"type=line|elements="}'::jsonb)::text;
        SELECT 'submit_unknown=' || ppg_game_admin_submit('preview-missing-game', '{"1":"type=line|elements="}'::jsonb)::text;
        SELECT 'submit_empty=' || ppg_game_admin_submit('${EMPTY_KEY}', '{"1":"type=line|elements="}'::jsonb)::text;
        SELECT 'start_unsupported=' || ppg_game_admin_start('${UNSUPPORTED_KEY}')::text;
        SELECT 'check_unsupported=' || ppg_game_admin_check_item('${UNSUPPORTED_KEY}', 1, 'pick=alpha')::text;
        SELECT 'submit_unsupported=' || ppg_game_admin_submit('${UNSUPPORTED_KEY}', '{"1":"pick=alpha"}'::jsonb)::text;
      ROLLBACK;`,
    )
    expect(lineValue(out, 'has_empty')).toBe('true')
    expect(lineValue(out, 'has_archived')).toBe('false')
    for (const label of ['start_archived', 'start_unknown']) {
      expect(jsonProbe(out, label), label).toEqual({
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    for (const label of ['check_archived', 'check_unknown', 'submit_archived', 'submit_unknown']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    for (const label of ['start_empty', 'check_empty', 'submit_empty']) {
      expect(jsonProbe(out, label), label).toMatchObject({
        detail: 'game_empty',
      })
    }
    expect(jsonProbe(out, 'start_invalid')).toEqual({
      status: 'invalid_input',
      detail: 'invalid_game_key',
    })
    for (const label of ['start_unsupported', 'check_unsupported', 'submit_unsupported']) {
      expect(jsonProbe(out, label), label).toMatchObject({
        status: 'error',
        detail: 'unsupported_template',
      })
    }
  },
)

test(
  'Admin preview denies teacher, learner, revoked and subject-less callers with stable tokens',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        ${asRole('teacher', ids.teacher)}
        SELECT 'teacher_start=' || ppg_game_admin_start('${DRAFT_KEY}')::text;
        SELECT 'teacher_check=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'teacher_submit=' || ppg_game_admin_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        SAVEPOINT sp_learner;
        RESET ROLE;
        ${asRole('learner', ids.learner1)}
        SELECT 'learner_start=' || ppg_game_admin_start('${DRAFT_KEY}')::text;
        SELECT 'learner_check=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'learner_submit=' || ppg_game_admin_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        ROLLBACK TO SAVEPOINT sp_learner;
        SAVEPOINT sp_nosub;
        RESET ROLE;
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"authenticated"}';
        SELECT 'nosub_start=' || ppg_game_admin_start('${DRAFT_KEY}')::text;
        SELECT 'nosub_check=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'nosub_submit=' || ppg_game_admin_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        ROLLBACK TO SAVEPOINT sp_nosub;
        SAVEPOINT sp_admin_nosub;
        RESET ROLE;
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"admin"}';
        SELECT 'admin_nosub_start=' || ppg_game_admin_start('${DRAFT_KEY}')::text;
        SELECT 'admin_nosub_check=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'admin_nosub_submit=' || ppg_game_admin_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        ROLLBACK TO SAVEPOINT sp_admin_nosub;
        SAVEPOINT sp_revoked;
        RESET ROLE;
        UPDATE public.ppg_profiles SET session_revoked_at = date_trunc('second', now()) WHERE id = '${ids.admin}';
        ${asRole('admin', ids.admin)}
        SELECT 'revoked_start=' || ppg_game_admin_start('${DRAFT_KEY}')::text;
        SELECT 'revoked_check=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'revoked_submit=' || ppg_game_admin_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        ROLLBACK TO SAVEPOINT sp_revoked;
      ROLLBACK;`,
    )
    for (const role of ['teacher', 'learner', 'revoked']) {
      expect(jsonProbe(out, `${role}_start`), role).toEqual({
        status: 'denied',
        detail: 'forbidden',
      })
      expect(jsonProbe(out, `${role}_check`), role).toEqual({
        ok: false,
        status: 'denied',
        detail: 'forbidden',
      })
      expect(jsonProbe(out, `${role}_submit`), role).toEqual({
        ok: false,
        status: 'denied',
        detail: 'forbidden',
      })
    }
    for (const role of ['nosub', 'admin_nosub']) {
      expect(jsonProbe(out, `${role}_start`), role).toEqual({
        status: 'unauthorized',
        detail: 'unauthorized',
      })
      expect(jsonProbe(out, `${role}_check`), role).toEqual({
        ok: false,
        status: 'unauthorized',
        detail: 'unauthorized',
      })
      expect(jsonProbe(out, `${role}_submit`), role).toEqual({
        ok: false,
        status: 'unauthorized',
        detail: 'unauthorized',
      })
    }
  },
)

test(
  'Admin preview works on draft/published regardless of learner gate, chapter publication, course active or chapter unlock',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        -- Close the admin's learner gate and make the draft game's chapter
        -- unpublished + its course inactive + lock the chapter for learners.
        UPDATE public.ppg_profiles SET consent = false, prettest_unlocked_override = false
          WHERE id = '${ids.admin}';
        DELETE FROM public.ppg_pretest_responses WHERE learner_id = '${ids.admin}';
        UPDATE public.ppg_games SET publication_state = 'draft' WHERE game_key = '${GAME.chartMatch}';
        UPDATE public.ppg_modules SET publication_state = 'draft' WHERE module_key = 'chapter-06';
        UPDATE public.ppg_courses SET is_active = false
          WHERE course_key = (SELECT course_key FROM public.ppg_modules WHERE module_key = 'chapter-06');
        ${gateOpen(ids.learner2)}
        ${asRole('admin', ids.admin)}
        SELECT 'start=' || ppg_game_admin_start('${DRAFT_KEY}')::text;
        SELECT 'check=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'submit=' || ppg_game_admin_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        SELECT 'catalog_has=' || (exists (
          SELECT 1 FROM jsonb_array_elements(ppg_game_admin_catalog()) e
           WHERE e ->> 'game_key' = '${DRAFT_KEY}' AND e ->> 'publication_state' = 'draft'
        ))::text;
        SAVEPOINT sp_learner;
        RESET ROLE;
        ${asRole('learner', ids.learner2)}
        SELECT 'learner_catalog_has=' || (
          EXISTS (SELECT 1 FROM ppg_game_catalog() c WHERE c.game_key = '${DRAFT_KEY}')
          OR EXISTS (SELECT 1 FROM ppg_game_catalog() c WHERE c.game_key = '${GAME.chartMatch}')
        )::text;
        SELECT 'learner_start=' || ppg_game_start('${DRAFT_KEY}')::text;
        SELECT 'learner_start_unavail=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'learner_check=' || ppg_game_check_item('${DRAFT_KEY}', 1, 'type=line|elements=')::text;
        SELECT 'learner_check_unavail=' || ppg_game_check_item('${GAME.chartMatch}', 1, '${CORRECT.chartMatch['1']}')::text;
        SELECT 'learner_submit=' || ppg_game_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        SELECT 'learner_submit_unavail=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        ROLLBACK TO SAVEPOINT sp_learner;
      ROLLBACK;`,
    )
    const start = jsonProbe(out, 'start')
    expect(start).toMatchObject({ status: 'ok', attempts: 0, best: { score: 0, stars: 0 } })
    expect(jsonProbe(out, 'check')).toMatchObject({ ok: true, correct: true })
    expect(jsonProbe(out, 'submit')).toMatchObject({
      ok: true,
      score: 1000,
      stars: 3,
      passed: true,
      reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
    })
    expect(lineValue(out, 'catalog_has')).toBe('true')

    expect(lineValue(out, 'learner_catalog_has')).toBe('false')
    expect(jsonProbe(out, 'learner_start')).toEqual({
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(jsonProbe(out, 'learner_start_unavail')).toEqual({
      status: 'not_found',
      detail: 'game_not_found',
    })
    for (const label of ['learner_check', 'learner_check_unavail', 'learner_submit', 'learner_submit_unavail']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
  },
)

test(
  'Admin start returns client-safe payloads only: no answer keys or explanations, neutral preview progress',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        ${asRole('admin', ids.admin)}
        SELECT 'draft_start=' || ppg_game_admin_start('${DRAFT_KEY}')::text;
        SELECT 'published_start=' || ppg_game_admin_start('${GAME.chartMatch}')::text;
      ROLLBACK;`,
    )
    for (const label of ['draft_start', 'published_start']) {
      const payload = jsonProbe(out, label)
      expect(payload.status, label).toBe('ok')
      expect(payload.game).toBeTruthy()
      expect(payload.best).toEqual({ score: 0, stars: 0 })
      expect(payload.attempts).toBe(0)
      expect(payload.reward).toEqual({
        xp_per_clear: 0,
        daily_cap: 50,
        daily_xp: 0,
        cleared: false,
      })
      expect(Array.isArray(payload.items)).toBe(true)
      expect(payload.items.length).toBeGreaterThan(0)
      for (const item of payload.items) {
        expect(Object.keys(item).sort()).toEqual(['order_index', 'payload', 'prompt_th'])
        expect(item).not.toHaveProperty('check_answer_key')
        expect(item).not.toHaveProperty('explanation_th')
      }
    }
    const rawDraftStart = lineValue(out, 'draft_start')
    expect(rawDraftStart).not.toContain('SECRET_EXPLANATION_ONE')
    expect(rawDraftStart).not.toContain('SECRET_EXPLANATION_TWO')
    expect(rawDraftStart).not.toContain('type=line|elements=')
    expect(rawDraftStart).not.toContain('type=pie|elements=legend')
    expect(rawDraftStart).not.toContain('check_answer_key')
    expect(rawDraftStart).not.toContain('explanation_th')
    expect(lineValue(out, 'published_start')).not.toContain('check_answer_key')
    expect(lineValue(out, 'published_start')).not.toContain('explanation_th')
  },
)

test(
  'Admin check: correct/wrong responses match learner check; invalid/empty/archived inputs map safely; no writes',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        ${asRole('admin', ids.admin)}
        ${adminCheck('correct', DRAFT_KEY, 1, 'type=line|elements=')}
        ${adminCheck('wrong', DRAFT_KEY, 2, 'type=line|elements=')}
        SELECT 'check_item2=' || ppg_game_admin_check_item('${DRAFT_KEY}', 2, 'type=pie|elements=legend')::text;
        ${adminCheck('order_zero', DRAFT_KEY, 0, 'type=line|elements=')}
        ${adminCheck('order_51', DRAFT_KEY, 51, 'type=line|elements=')}
        ${adminCheck('order_missing', DRAFT_KEY, 9, 'type=line|elements=')}
        ${adminCheck('bad_syntax', DRAFT_KEY, 1, 'z1=tool|z2=tool')}
        SELECT 'blank=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, '   ')::text;
        SELECT 'ctrl=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, 'type=line' || chr(1) || '|elements=')::text;
        SELECT 'long=' || ppg_game_admin_check_item('${DRAFT_KEY}', 1, repeat('a', 513))::text;
        SELECT 'bad_key=' || ppg_game_admin_check_item('bad key', 1, 'type=line|elements=')::text;
        ${adminCheck('published_check', GAME.chartMatch, 1, CORRECT.chartMatch['1'])}
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts;
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger;
      ROLLBACK;`,
    )
    expect(jsonProbe(out, 'correct')).toEqual({
      ok: true,
      correct: true,
      correct_answer: 'type=line|elements=',
      explanation_th: 'SECRET_EXPLANATION_ONE',
    })
    expect(jsonProbe(out, 'wrong')).toMatchObject({
      ok: true,
      correct: false,
      correct_answer: 'type=pie|elements=legend',
      explanation_th: 'SECRET_EXPLANATION_TWO',
    })
    expect(jsonProbe(out, 'check_item2')).toMatchObject({ ok: true, correct: true })
    expect(jsonProbe(out, 'published_check')).toMatchObject({ ok: true, correct: true })
    for (const label of ['blank', 'ctrl', 'long']) {
      expect(jsonProbe(out, label), label).toMatchObject({
        ok: false,
        status: 'invalid_input',
        detail: 'invalid_answer_format',
      })
    }
    // order_zero/order_51 fail the order_index check before syntax; check detail.
    expect(jsonProbe(out, 'order_zero')).toEqual({
      ok: false,
      status: 'invalid_input',
      detail: 'invalid_item',
    })
    expect(jsonProbe(out, 'order_51')).toEqual({
      ok: false,
      status: 'invalid_input',
      detail: 'invalid_item',
    })
    expect(jsonProbe(out, 'order_missing')).toEqual({
      ok: false,
      status: 'not_found',
      detail: 'invalid_item',
    })
    expect(jsonProbe(out, 'bad_syntax')).toEqual({
      ok: false,
      status: 'invalid_input',
      detail: 'invalid_answer_format',
    })
    expect(jsonProbe(out, 'bad_key')).toEqual({
      ok: false,
      status: 'invalid_input',
      detail: 'invalid_game_key',
    })
    // No attempts/ledger rows were written by checks (local seed has none).
    expect(lineValue(out, 'attempts')).toBe('0')
    expect(lineValue(out, 'ledger')).toBe('0')
  },
)

test(
  'Admin submit scores/feeds back like learner submit, returns the preview reward and writes nothing',
  { skip: !hasLocalStack },
  () => {
    const wrongChart = {
      '4': 'type=column|elements=',
      '5': 'type=column|elements=',
      '6': 'type=column|elements=',
    }
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        -- Give the admin a prior attempt/ledger row to prove preview leaves
        -- attempts, best and rewards untouched.
        INSERT INTO public.ppg_game_attempts
          (learner_id, game_key, mode, score, accuracy, correct_count, total_items, longest_streak, stars)
        VALUES ('${ids.admin}', '${GAME.chartMatch}', 'practice', 600, 0.5, 3, 6, 3, 1);
        INSERT INTO public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
        VALUES ('${ids.admin}', 'game_clear', '${GAME.chartMatch}', 10);
        SELECT 'before_attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.admin}';
        SELECT 'before_ledger=' || count(*) || ':' || coalesce(sum(amount), 0)
          FROM public.ppg_xp_ledger WHERE learner_id = '${ids.admin}' AND event_type = 'game_clear';
        ${asRole('admin', ids.admin)}
        ${adminSubmit('perfect', GAME.chartMatch, CORRECT.chartMatch)}
        ${adminSubmit('five', GAME.chartMatch, {
          ...CORRECT.chartMatch,
          '1': 'type=column|elements=',
        })}
        ${adminSubmit('boundary', GAME.chartMatch, {
          '1': CORRECT.chartMatch['1'],
          '2': CORRECT.chartMatch['2'],
          '3': CORRECT.chartMatch['3'],
          ...wrongChart,
        })}
        ${adminSubmit('wrong', GAME.chartMatch, {
          '1': 'type=column|elements=',
          '2': 'type=column|elements=',
          '3': 'type=column|elements=',
          '4': 'type=column|elements=',
          '5': 'type=column|elements=',
          '6': 'type=column|elements=',
        })}
        ${adminSubmit('draft_perfect', DRAFT_KEY, {
          '1': 'type=line|elements=',
          '2': 'type=pie|elements=legend',
        })}
        ${adminSubmit('text_doctor', GAME.textDoctor, CORRECT.textDoctor)}
        ${adminSubmit('timing', GAME.timingDirector, CORRECT.timingDirector)}
        ${adminSubmit('story', GAME.storyOrder, CORRECT.storyOrder)}
        ${adminSubmit('hotspot', GAME.ribbonRush, CORRECT.ribbonRush)}
        ${adminSubmit('mode_challenge', DRAFT_KEY, {
          '1': 'type=line|elements=',
          '2': 'type=pie|elements=legend',
        }, { mode: 'challenge', duration: 1234 })}
        RESET ROLE;
        SELECT 'after_attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.admin}';
        SELECT 'after_ledger=' || count(*) || ':' || coalesce(sum(amount), 0)
          FROM public.ppg_xp_ledger WHERE learner_id = '${ids.admin}' AND event_type = 'game_clear';
        SELECT 'after_game_ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.admin}' AND event_type = 'game_clear' AND event_ref = '${GAME.chartMatch}';
        SELECT 'best_untouched=' || coalesce(max(score), 0)
          FROM public.ppg_game_attempts WHERE learner_id = '${ids.admin}' AND game_key = '${GAME.chartMatch}';
      ROLLBACK;`,
    )

    const perfect = jsonProbe(out, 'perfect')
    expect(perfect).toMatchObject({
      ok: true,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 6,
      total_items: 6,
      longest_streak: 6,
      passed: true,
    })
    expect(perfect.best).toEqual({ score: 1000, stars: 3, is_personal_best: false })
    expect(perfect.reward).toEqual({
      xp_awarded: 0,
      daily_xp: 0,
      daily_cap: 50,
      reason: 'preview',
    })
    expect(perfect.feedback).toHaveLength(6)
    expect(perfect.feedback[0]).toMatchObject({
      order_index: 1,
      correct: true,
      correct_answer: 'type=line|elements=axis_titles+title',
    })
    expect(typeof perfect.feedback[0].explanation_th).toBe('string')
    expect(perfect.feedback[0].explanation_th.length).toBeGreaterThan(0)

    const five = jsonProbe(out, 'five')
    expect(five).toMatchObject({
      ok: true,
      score: 867,
      accuracy: 0.8333,
      stars: 2,
      correct_count: 5,
      longest_streak: 5,
      passed: true,
    })
    expect(five.best).toEqual({ score: 867, stars: 2, is_personal_best: false })
    expect(five.reward).toEqual({
      xp_awarded: 0,
      daily_xp: 0,
      daily_cap: 50,
      reason: 'preview',
    })
    expect(five.feedback[0]).toMatchObject({
      order_index: 1,
      correct: false,
      correct_answer: 'type=line|elements=axis_titles+title',
    })

    const boundary = jsonProbe(out, 'boundary')
    expect(boundary).toMatchObject({
      ok: true,
      score: 600,
      accuracy: 0.5,
      stars: 1,
      correct_count: 3,
      passed: true,
      reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
    })

    const wrong = jsonProbe(out, 'wrong')
    expect(wrong).toMatchObject({
      ok: true,
      score: 200,
      accuracy: 0,
      stars: 1,
      correct_count: 0,
      longest_streak: 0,
      passed: false,
      reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
    })
    expect(wrong.best).toEqual({ score: 200, stars: 1, is_personal_best: false })

    for (const [label, count] of [
      ['draft_perfect', 2],
      ['text_doctor', 6],
      ['timing', 6],
      ['story', 6],
      ['hotspot', 6],
    ] as const) {
      const result = jsonProbe(out, label)
      expect(result, label).toMatchObject({
        ok: true,
        score: 1000,
        stars: 3,
        passed: true,
        total_items: count,
        correct_count: count,
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'preview' },
      })
      expect(result.best).toEqual({
        score: 1000,
        stars: 3,
        is_personal_best: false,
      })
    }
    expect(jsonProbe(out, 'mode_challenge')).toMatchObject({
      ok: true,
      score: 1000,
      reward: { reason: 'preview' },
    })

    // Zero writes: attempts + ledger + best unchanged.
    expect(lineValue(out, 'before_attempts')).toBe('1')
    expect(lineValue(out, 'after_attempts')).toBe('1')
    expect(lineValue(out, 'before_ledger')).toBe('1:10')
    expect(lineValue(out, 'after_ledger')).toBe('1:10')
    expect(lineValue(out, 'after_game_ledger')).toBe('1')
    expect(lineValue(out, 'best_untouched')).toBe('600')
  },
)

test(
  'Admin submit mirrors learner validation tokens for malformed, incomplete, unknown, mode and duration inputs',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        ${asRole('admin', ids.admin)}
        SELECT 'm_key=' || ppg_game_admin_submit('bad key', '{"1":"a"}'::jsonb)::text;
        SELECT 'm_null_object=' || ppg_game_admin_submit('${GAME.chartMatch}', 'null'::jsonb)::text;
        SELECT 'm_scalar=' || ppg_game_admin_submit('${GAME.chartMatch}', '"text"'::jsonb)::text;
        SELECT 'm_array=' || ppg_game_admin_submit('${GAME.chartMatch}', '[]'::jsonb)::text;
        SELECT 'm_many=' || ppg_game_admin_submit('${GAME.chartMatch}', (select jsonb_object_agg(i::text, 'a'::text) from generate_series(1, 51) i))::text;
        SELECT 'm_type=' || ppg_game_admin_submit('${GAME.chartMatch}', '{"1":1,"2":"a","3":"a","4":"b","5":"a","6":"c"}'::jsonb)::text;
        SELECT 'm_empty=' || ppg_game_admin_submit('${GAME.chartMatch}', '{"1":"","2":"a","3":"a","4":"b","5":"a","6":"c"}'::jsonb)::text;
        SELECT 'm_blank=' || ppg_game_admin_submit('${GAME.chartMatch}', '{"1":"   ","2":"a","3":"a","4":"b","5":"a","6":"c"}'::jsonb)::text;
        SELECT 'm_long=' || ppg_game_admin_submit('${GAME.chartMatch}', jsonb_build_object('1', repeat('a', 513), '2', 'a', '3', 'a', '4', 'b', '5', 'a', '6', 'c'))::text;
        SELECT 'm_ctrl=' || ppg_game_admin_submit('${GAME.chartMatch}', jsonb_build_object('1', 'a' || chr(1), '2', 'a', '3', 'a', '4', 'b', '5', 'a', '6', 'c'))::text;
        SELECT 'm_missing=' || ppg_game_admin_submit('${GAME.chartMatch}', '{"1":"a"}'::jsonb)::text;
        SELECT 'm_unknown=' || ppg_game_admin_submit('${GAME.chartMatch}', '{"1":"a","2":"a","3":"a","4":"b","5":"a","6":"c","7":"a"}'::jsonb)::text;
        SELECT 'm_score=' || ppg_game_admin_submit('${GAME.chartMatch}', '{"1":"a","2":"a","3":"a","4":"b","5":"a","6":"c","score":"1000"}'::jsonb)::text;
        SELECT 'm_syntax=' || ppg_game_admin_submit('${GAME.chartMatch}', '{"1":"type=line","2":"type=pie|elements=legend+title","3":"type=column|elements=data_labels+title","4":"type=scatter|elements=axis_titles+title","5":"type=line|elements=","6":"type=pie|elements=data_labels+legend+title"}'::jsonb)::text;
        SELECT 'm_syntax_grid=' || ppg_game_admin_submit('${GAME.chartMatch}', ${answersLit(CORRECT.ribbonRush)})::text;
        SELECT 'm_mode=' || ppg_game_admin_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)}, 'speedrun', null)::text;
        SELECT 'm_duration=' || ppg_game_admin_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)}, 'practice', -1)::text;
        RESET ROLE;
        SELECT 'writes=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.admin}';
      ROLLBACK;`,
    )
    const expected: Array<[string, string, string]> = [
      ['m_key', 'invalid_input', 'invalid_game_key'],
      ['m_null_object', 'invalid_input', 'invalid_answers'],
      ['m_scalar', 'invalid_input', 'invalid_answers'],
      ['m_array', 'invalid_input', 'invalid_answers'],
      ['m_many', 'invalid_input', 'invalid_answers'],
      ['m_type', 'invalid_input', 'invalid_answer_format'],
      ['m_empty', 'invalid_input', 'invalid_answer_format'],
      ['m_blank', 'invalid_input', 'invalid_answer_format'],
      ['m_long', 'invalid_input', 'invalid_answer_format'],
      ['m_ctrl', 'invalid_input', 'invalid_answer_format'],
      ['m_missing', 'invalid_input', 'incomplete_answers'],
      ['m_unknown', 'invalid_input', 'unknown_answers'],
      ['m_score', 'invalid_input', 'unknown_answers'],
      ['m_syntax', 'invalid_input', 'invalid_answer_format'],
      ['m_syntax_grid', 'invalid_input', 'invalid_answer_format'],
      ['m_mode', 'invalid_input', 'invalid_mode'],
      ['m_duration', 'invalid_input', 'invalid_duration'],
    ]
    for (const [label, status, detail] of expected) {
      expect(jsonProbe(out, label), label).toEqual({ ok: false, status, detail })
    }
    expect(lineValue(out, 'writes')).toBe('0')
  },
)

test(
  'Admin preview RPC grants are authenticated-only and definer/safe-search-path',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      SELECT 'catalog_auth=' || has_function_privilege('authenticated', 'public.ppg_game_admin_catalog()', 'execute')::text;
      SELECT 'start_auth=' || has_function_privilege('authenticated', 'public.ppg_game_admin_start(text)', 'execute')::text;
      SELECT 'check_auth=' || has_function_privilege('authenticated', 'public.ppg_game_admin_check_item(text,integer,text)', 'execute')::text;
      SELECT 'submit_auth=' || has_function_privilege('authenticated', 'public.ppg_game_admin_submit(text,jsonb,text,integer)', 'execute')::text;
      SELECT 'catalog_anon=' || has_function_privilege('anon', 'public.ppg_game_admin_catalog()', 'execute')::text;
      SELECT 'start_anon=' || has_function_privilege('anon', 'public.ppg_game_admin_start(text)', 'execute')::text;
      SELECT 'check_anon=' || has_function_privilege('anon', 'public.ppg_game_admin_check_item(text,integer,text)', 'execute')::text;
      SELECT 'submit_anon=' || has_function_privilege('anon', 'public.ppg_game_admin_submit(text,jsonb,text,integer)', 'execute')::text;
      SELECT 'catalog_svc=' || has_function_privilege('service_role', 'public.ppg_game_admin_catalog()', 'execute')::text;
      SELECT 'start_svc=' || has_function_privilege('service_role', 'public.ppg_game_admin_start(text)', 'execute')::text;
      SELECT 'check_svc=' || has_function_privilege('service_role', 'public.ppg_game_admin_check_item(text,integer,text)', 'execute')::text;
      SELECT 'submit_svc=' || has_function_privilege('service_role', 'public.ppg_game_admin_submit(text,jsonb,text,integer)', 'execute')::text;
      SELECT 'catalog_authenticator=' || has_function_privilege('authenticator', 'public.ppg_game_admin_catalog()', 'execute')::text;
      SELECT 'submit_supabase_auth_admin=' || has_function_privilege('supabase_auth_admin', 'public.ppg_game_admin_submit(text,jsonb,text,integer)', 'execute')::text;
      SELECT 'public_grants=' || count(*) FROM information_schema.routine_privileges
        WHERE routine_schema = 'public'
          AND routine_name IN ('ppg_game_admin_catalog', 'ppg_game_admin_start', 'ppg_game_admin_check_item', 'ppg_game_admin_submit')
          AND grantee = 'PUBLIC';
      SELECT 'definer=' || string_agg(p.proname || ':' || p.prosecdef::text || ':' || (p.proconfig::text LIKE '%search_path%')::text, ',' ORDER BY p.proname)
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('ppg_game_admin_catalog', 'ppg_game_admin_start', 'ppg_game_admin_check_item', 'ppg_game_admin_submit');
      SELECT 'volatile=' || string_agg(p.proname || ':' || p.provolatile::text, ',' ORDER BY p.proname)
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('ppg_game_admin_catalog', 'ppg_game_admin_start', 'ppg_game_admin_check_item', 'ppg_game_admin_submit');
    `)
    for (const label of ['catalog_auth', 'start_auth', 'check_auth', 'submit_auth']) {
      expect(lineValue(out, label), label).toBe('true')
    }
    for (const label of [
      'catalog_anon',
      'start_anon',
      'check_anon',
      'submit_anon',
      'catalog_svc',
      'start_svc',
      'check_svc',
      'submit_svc',
      'catalog_authenticator',
      'submit_supabase_auth_admin',
    ]) {
      expect(lineValue(out, label), label).toBe('false')
    }
    expect(lineValue(out, 'public_grants')).toBe('0')
    expect(lineValue(out, 'definer')).toBe(
      'ppg_game_admin_catalog:true:true,' +
        'ppg_game_admin_check_item:true:true,' +
        'ppg_game_admin_start:true:true,' +
        'ppg_game_admin_submit:true:true',
    )
    expect(lineValue(out, 'volatile')).toBe(
      'ppg_game_admin_catalog:s,' +
        'ppg_game_admin_check_item:s,' +
        'ppg_game_admin_start:s,' +
        'ppg_game_admin_submit:s',
    )

    // The anon Postgres role cannot execute the admin RPC directly.
    const anonOut = sql(`
      BEGIN;
        SET LOCAL role anon;
        SELECT count(*) FROM public.ppg_game_admin_catalog();
      ROLLBACK;`,
    )
    expect(anonOut).toMatch(/permission denied/i)
  },
)

test(
  'Learner catalog/start/check/submit remain limited to published + available games after the admin RPCs exist',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${seedPreviewFixtures}
        -- A published game whose chapter is unpublished becomes unavailable.
        UPDATE public.ppg_modules SET publication_state = 'draft' WHERE module_key = 'chapter-06';
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        SELECT 'catalog_keys=' || coalesce(string_agg(c.game_key, ',' ORDER BY c.game_key), '')
          FROM ppg_game_catalog() c;
        SELECT 'start_draft=' || ppg_game_start('${DRAFT_KEY}')::text;
        SELECT 'start_archived=' || ppg_game_start('${ARCHIVED_KEY}')::text;
        SELECT 'start_unavail=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'check_unavail=' || ppg_game_check_item('${GAME.chartMatch}', 1, '${CORRECT.chartMatch['1']}')::text;
        SELECT 'submit_unavail=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        SELECT 'submit_draft=' || ppg_game_submit('${DRAFT_KEY}', '{"1":"type=line|elements=","2":"type=pie|elements=legend"}'::jsonb)::text;
        SELECT 'rls_visible=' || count(*) FROM public.ppg_games;
        SAVEPOINT sp_teacher;
        RESET ROLE;
        ${asRole('teacher', ids.teacher)}
        SELECT 'teacher_catalog_has_draft=' || (
          EXISTS (SELECT 1 FROM ppg_game_catalog() c WHERE c.game_key = '${DRAFT_KEY}')
          OR EXISTS (SELECT 1 FROM ppg_game_catalog() c WHERE c.game_key = '${ARCHIVED_KEY}')
        )::text;
        SELECT 'teacher_catalog_has_unavail=' || (
          EXISTS (SELECT 1 FROM ppg_game_catalog() c WHERE c.game_key = '${GAME.chartMatch}')
        )::text;
        ROLLBACK TO SAVEPOINT sp_teacher;
      ROLLBACK;`,
    )
    const catalogKeys = lineValue(out, 'catalog_keys').split(',').filter(Boolean)
    expect(catalogKeys).not.toContain(DRAFT_KEY)
    expect(catalogKeys).not.toContain(DRAFT_SINGLE_KEY)
    expect(catalogKeys).not.toContain(EMPTY_KEY)
    expect(catalogKeys).not.toContain(ARCHIVED_KEY)
    expect(catalogKeys).not.toContain(UNSUPPORTED_KEY)
    expect(catalogKeys).not.toContain(GAME.chartMatch)
    expect(catalogKeys).toContain(GAME.textDoctor)
    expect(catalogKeys).toContain(GAME.timingDirector)

    for (const label of ['start_draft', 'start_archived', 'start_unavail']) {
      expect(jsonProbe(out, label), label).toEqual({
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    for (const label of ['check_unavail', 'submit_unavail', 'submit_draft']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    // RLS direct SELECT on ppg_games exposes only the 8 still-available
    // published games (draft/archived/unavailable rows are hidden).
    expect(lineValue(out, 'rls_visible')).toBe('8')
    expect(lineValue(out, 'teacher_catalog_has_draft')).toBe('false')
    expect(lineValue(out, 'teacher_catalog_has_unavail')).toBe('false')
  },
)
