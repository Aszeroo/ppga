import { test, expect } from 'vitest'

import { execSync, spawn } from 'node:child_process'

/**
 * Learning Arcade GAME-02 database-seam tests: exercised against the REAL local
 * Postgres in hermetic BEGIN/ROLLBACK transactions (owner setup for the gate
 * state, then `SET LOCAL role authenticated` + `request.jwt.claims`).
 *
 * Covers: answer-key/explanation non-disclosure on direct SELECT and start RPC,
 * start payload options/cards, server-side scoring and boundary stars/pass,
 * longest streak, first-clear +10 XP once, replay/no-XP, Asia/Bangkok daily cap,
 * role/gate/publication/chapter/course denials, execute privileges, submit rate
 * limiting, learner-wide concurrency lock, XP summary/leaderboard game_clear
 * inclusion, direct write lockdown, RLS read scope, item content shape
 * integrity, and unchanged research table content + learner 64110001 local XP
 * baseline (0 XP seeded locally; the production 2300 XP invariant is tracked
 * separately and not asserted unless locally seeded). Guarded: skips without
 * the local stack.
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
  storyboard: 'chapter-02-storyboard-builder',
  ribbonRush: 'chapter-03-ribbon-rush',
  objectFixer: 'chapter-05-object-fixer',
  diagramDetective: 'chapter-07-diagram-detective',
  presentationDay: 'chapter-09-presentation-day',
} as const

const ALL_GAME_KEYS =
  'chapter-01-slide-storyline,chapter-02-storyboard-builder,chapter-03-ribbon-rush,' +
  'chapter-04-text-doctor,chapter-05-object-fixer,chapter-06-chart-match,' +
  'chapter-07-diagram-detective,chapter-08-timing-director,chapter-09-presentation-day'
const ORDERED_GAME_KEYS =
  'chapter-04-text-doctor,chapter-06-chart-match,chapter-08-timing-director,' +
  'chapter-01-slide-storyline,chapter-02-storyboard-builder,chapter-03-ribbon-rush,' +
  'chapter-05-object-fixer,chapter-07-diagram-detective,chapter-09-presentation-day'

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
  storyboard: {
    '1': 's1=content|s2=characters|s3=board|s4=animate|s5=review',
    '2': 's1=image|s2=sound|s3=cast|s4=camera',
    '3': 's1=goal|s2=gather|s3=select|s4=draft|s5=check',
    '4': 's1=theme|s2=scene|s3=synopsis|s4=message|s5=character',
    '5': 's1=content|s2=visuals|s3=audio|s4=motion',
    '6': 's1=readthrough|s2=flow|s3=dialogue|s4=pages',
  },
  ribbonRush: {
    '1': 'pick=table',
    '2': 'pick=slide_sorter',
    '3': 'pick=from_beginning',
    '4': 'pick=slide_master',
    '5': 'pick=save_as',
    '6': 'pick=ribbon',
  },
  objectFixer: {
    '1': 'z1=corrections|z2=crop',
    '2': 'z1=picture_layout|z2=picture_border',
    '3': 'z1=shape_fill|z2=shape_outline',
    '4': 'z1=bring_forward|z2=send_to_back',
    '5': 'z1=group|z2=change_shape',
    '6': 'z1=picture_effects|z2=reset_picture',
  },
  diagramDetective: {
    '1': 'pick=hierarchy',
    '2': 'pick=cycle',
    '3': 'pick=demote',
    '4': 'pick=header_row',
    '5': 'pick=merge_cells',
    '6': 'pick=split_cells',
  },
  presentationDay: {
    '1': 'pick=handout',
    '2': 'pick=presenter_view',
    '3': 'pick=pdf',
    '4': 'pick=rehearse',
    '5': 'pick=setup_show',
    '6': 'pick=share_link',
  },
} as const

const sql = (statement: string) =>
  execSync(`docker exec -i supabase_db_ppga psql -U postgres -tA 2>&1`, {
    input: statement,
    encoding: 'utf8',
  })

const asRole = (role: string, sub: string) =>
  `SET LOCAL role authenticated; SET LOCAL "request.jwt.claims" = '{"role":"${role}","sub":"${sub}"}';`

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

const psqlAsync = (statement: string, timeoutMs = 15_000) =>
  new Promise<{ out: string; err: string; code: number | null }>((resolve, reject) => {
    // Pass SQL as an argv command so the child never depends on stdin flushing
    // while the test event loop is busy with a synchronous psql probe.
    const child = spawn(
      'docker',
      [
        'exec',
        'supabase_db_ppga',
        'psql',
        '-U',
        'postgres',
        '-tA',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        statement,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let out = ''
    let err = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill('SIGKILL')
      reject(new Error(`psql timed out after ${timeoutMs}ms: ${statement.slice(0, 160)}`))
    }, timeoutMs)
    child.stdout.on('data', (chunk) => {
      out += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      err += String(chunk)
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ out, err, code })
    })
  })

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function waitFor(
  predicate: () => Promise<boolean>,
  timeoutMs = 10_000,
  intervalMs = 25,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  return false
}

const advisoryLockKey = (learnerId: string) =>
  `hashtextextended('ppg_game_submit:learner:${learnerId}', 0)`

const advisoryLockCount = async (keyExpr: string, granted: boolean) => {
  const result = await psqlAsync(`
    SELECT count(*) FROM pg_locks l
     WHERE l.locktype = 'advisory' AND l.objsubid = 1
       AND ${granted ? 'l.granted' : 'NOT l.granted'}
       AND l.classid::bigint = ((${keyExpr} >> 32) & x'ffffffff'::bigint)
       AND l.objid::bigint = (${keyExpr} & x'ffffffff'::bigint);`)
  if (result.code !== 0) throw new Error(result.err || result.out)
  return Number(result.out.trim())
}

// Simpler explicit submit helper for readable SQL.
const submit = (
  label: string,
  gameKey: string,
  answers: Record<string, string>,
  opts: { mode?: string; duration?: number } = {},
) =>
  `SELECT '${label}=' || ppg_game_submit('${gameKey}', ${answersLit(answers)}, '${
    opts.mode ?? 'practice'
  }', ${opts.duration === undefined ? 'null' : opts.duration})::text;`

const nowBangkokNoon = `(((now() at time zone 'Asia/Bangkok')::date + time '12:00') at time zone 'Asia/Bangkok')`

test(
  'Item content shape integrity: 9 published games x 6 items, template payloads/keys valid, no key fields in payload',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      SELECT 'games=' || count(*) FROM public.ppg_games WHERE publication_state = 'published';
      SELECT 'game_keys=' || string_agg(game_key || ':' || template || ':' || chapter_key, ',' ORDER BY order_index)
        FROM public.ppg_games WHERE publication_state = 'published';
      SELECT 'items=' || count(*) FROM public.ppg_game_items;
      SELECT 'bad_counts=' || count(*) FROM (
        SELECT game_key FROM public.ppg_game_items GROUP BY game_key HAVING count(*) <> 6
      ) x;
      SELECT 'empty_copy=' || count(*) FROM public.ppg_games
        WHERE length(btrim(title_th)) = 0 OR length(btrim(description_th)) = 0;
      SELECT 'empty_items=' || count(*) FROM public.ppg_game_items
        WHERE length(btrim(prompt_th)) = 0 OR length(btrim(check_answer_key)) = 0
           OR length(btrim(explanation_th)) = 0;
      SELECT 'payload_key_leak=' || count(*) FROM public.ppg_game_items
        WHERE payload::text ~* 'check_answer_key|answer_key|explanation_th|is_correct';
      SELECT 'bad_slide_clinic=' || count(*) FROM public.ppg_game_items i
       JOIN public.ppg_games g ON g.game_key = i.game_key
       WHERE g.template = 'slide_clinic' AND NOT (
         i.payload ->> 'kind' = 'slide_clinic'
         AND jsonb_typeof(i.payload -> 'slide') = 'object'
         AND length(coalesce(i.payload -> 'slide' ->> 'title_th', '')) > 0
         AND jsonb_typeof(i.payload -> 'slide' -> 'lines') = 'array'
         AND jsonb_array_length(i.payload -> 'slide' -> 'lines') BETWEEN 1 AND 20
         AND jsonb_typeof(i.payload -> 'zones') = 'array'
         AND jsonb_array_length(i.payload -> 'zones') = 2
         AND jsonb_typeof(i.payload -> 'tools') = 'array'
         AND jsonb_array_length(i.payload -> 'tools') BETWEEN 4 AND 5
         AND i.check_answer_key ~ '^z[1-9][0-9]*=[a-z0-9_]+([|]z[1-9][0-9]*=[a-z0-9_]+)*$'
         AND i.check_answer_key = (
           SELECT string_agg(tok, '|' ORDER BY split_part(tok, '=', 1))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         )
         AND (
           SELECT array_agg(z ->> 'key' ORDER BY z ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'zones') z
             WHERE (z ->> 'key') ~ '^z[1-9][0-9]*$'
               AND length(coalesce(z ->> 'label_th', '')) > 0
         ) = (
           SELECT array_agg(split_part(tok, '=', 1) ORDER BY split_part(tok, '=', 1))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         )
         AND (
           SELECT count(DISTINCT z ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'zones') z
         ) = 2
         AND (
           SELECT count(DISTINCT t ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'tools') t
         ) = jsonb_array_length(i.payload -> 'tools')
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'tools') t
             WHERE (t ->> 'key') ~ '^[a-z0-9_]+$'
               AND length(coalesce(t ->> 'label_th', '')) > 0
         ) = jsonb_array_length(i.payload -> 'tools')
         AND NOT EXISTS (
           SELECT 1
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
             WHERE split_part(tok, '=', 2) NOT IN (
               SELECT t ->> 'key' FROM jsonb_array_elements(i.payload -> 'tools') t
             )
         )
       );
      SELECT 'bad_chart_lab=' || count(*) FROM public.ppg_game_items i
       JOIN public.ppg_games g ON g.game_key = i.game_key
       WHERE g.template = 'chart_lab' AND NOT (
         i.payload ->> 'kind' = 'chart_lab'
         AND length(coalesce(i.payload ->> 'story_th', '')) > 0
         AND length(btrim(coalesce(i.payload ->> 'title_th', ''))) > 0
         AND length(btrim(coalesce(i.payload ->> 'axis_x_th', ''))) > 0
         AND length(btrim(coalesce(i.payload ->> 'axis_y_th', ''))) > 0
         AND length(btrim(coalesce(i.payload ->> 'legend_th', ''))) > 0
         AND jsonb_typeof(i.payload -> 'data') = 'object'
         AND jsonb_typeof(i.payload -> 'data' -> 'labels') = 'array'
         AND jsonb_typeof(i.payload -> 'data' -> 'values') = 'array'
         AND jsonb_array_length(i.payload -> 'data' -> 'labels') =
             jsonb_array_length(i.payload -> 'data' -> 'values')
         AND jsonb_array_length(i.payload -> 'data' -> 'labels') > 0
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'data' -> 'labels') l
             WHERE length(coalesce(l #>> '{}', '')) > 0
         ) = jsonb_array_length(i.payload -> 'data' -> 'labels')
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'data' -> 'values') v
             WHERE jsonb_typeof(v) = 'number'
         ) = jsonb_array_length(i.payload -> 'data' -> 'values')
         AND (
           SELECT array_agg(o ->> 'key' ORDER BY o ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'chartOptions') o
         ) = ARRAY['column', 'line', 'pie', 'scatter']
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'chartOptions') o
             WHERE length(coalesce(o ->> 'label_th', '')) > 0
         ) = 4
         AND (
           SELECT array_agg(o ->> 'key' ORDER BY o ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'elementOptions') o
         ) = ARRAY['axis_titles', 'data_labels', 'legend', 'title']
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'elementOptions') o
             WHERE length(coalesce(o ->> 'label_th', '')) > 0
         ) = 4
         AND i.check_answer_key ~ '^type=[a-z0-9_]+[|]elements=([a-z0-9_]+([+][a-z0-9_]+)*)?$'
         AND substring(i.check_answer_key from '^type=([a-z0-9_]+)[|]elements=') IN (
           SELECT o ->> 'key' FROM jsonb_array_elements(i.payload -> 'chartOptions') o
         )
         AND (
           CASE WHEN split_part(i.check_answer_key, 'elements=', 2) = ''
                THEN ARRAY[]::text[]
                ELSE string_to_array(split_part(i.check_answer_key, 'elements=', 2), '+')
           END
         ) = (
           SELECT coalesce(array_agg(x ORDER BY x), ARRAY[]::text[])
             FROM (
               SELECT DISTINCT x
                 FROM unnest(
                   CASE WHEN split_part(i.check_answer_key, 'elements=', 2) = ''
                        THEN ARRAY[]::text[]
                        ELSE string_to_array(split_part(i.check_answer_key, 'elements=', 2), '+')
                   END
                 ) x
             ) d
         )
         AND NOT EXISTS (
           SELECT 1
             FROM unnest(
               CASE WHEN split_part(i.check_answer_key, 'elements=', 2) = ''
                    THEN ARRAY[]::text[]
                    ELSE string_to_array(split_part(i.check_answer_key, 'elements=', 2), '+')
               END
             ) x
             WHERE x NOT IN (
               SELECT o ->> 'key' FROM jsonb_array_elements(i.payload -> 'elementOptions') o
             )
         )
       );
      SELECT 'bad_stage_cue=' || count(*) FROM public.ppg_game_items i
       JOIN public.ppg_games g ON g.game_key = i.game_key
       WHERE g.template = 'stage_cue' AND NOT (
         i.payload ->> 'kind' = 'stage_cue'
         AND jsonb_typeof(i.payload -> 'scene') = 'object'
         AND length(coalesce(i.payload -> 'scene' ->> 'title_th', '')) > 0
         AND jsonb_typeof(i.payload -> 'scene' -> 'objects') = 'array'
         AND jsonb_array_length(i.payload -> 'scene' -> 'objects') > 0
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'scene' -> 'objects') o
             WHERE (o ->> 'key') ~ '^[a-z0-9_]+$'
               AND length(coalesce(o ->> 'label_th', '')) > 0
         ) = jsonb_array_length(i.payload -> 'scene' -> 'objects')
         AND (
           SELECT count(DISTINCT o ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'scene' -> 'objects') o
         ) = jsonb_array_length(i.payload -> 'scene' -> 'objects')
         AND jsonb_typeof(i.payload -> 'slots') = 'array'
         AND jsonb_array_length(i.payload -> 'slots') = 3
         AND (
           SELECT array_agg(s ->> 'key' ORDER BY s ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'slots') s
             WHERE (s ->> 'key') ~ '^s[1-9][0-9]*$'
               AND length(coalesce(s ->> 'label_th', '')) > 0
         ) = ARRAY['s1', 's2', 's3']
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'slots') s
             WHERE length(coalesce(s ->> 'object_key', '')) > 0
               AND (s ->> 'object_key') IN (
                 SELECT o ->> 'key'
                   FROM jsonb_array_elements(i.payload -> 'scene' -> 'objects') o
               )
         ) = jsonb_array_length(i.payload -> 'slots')
         AND jsonb_typeof(i.payload -> 'cueOptions') = 'array'
         AND jsonb_array_length(i.payload -> 'cueOptions') BETWEEN 4 AND 5
         AND (
           SELECT count(DISTINCT c ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'cueOptions') c
         ) = jsonb_array_length(i.payload -> 'cueOptions')
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'cueOptions') c
             WHERE (c ->> 'key') ~ '^[a-z0-9_]+$'
               AND length(coalesce(c ->> 'label_th', '')) > 0
               AND (c ->> 'effect') IN ('fade', 'slide', 'zoom', 'pop', 'pulse', 'exit')
         ) = jsonb_array_length(i.payload -> 'cueOptions')
         AND i.check_answer_key ~ '^s[1-9][0-9]*=[a-z0-9_]+([|]s[1-9][0-9]*=[a-z0-9_]+)*$'
         AND i.check_answer_key = (
           SELECT string_agg(tok, '|' ORDER BY split_part(tok, '=', 1))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         )
         AND (
           SELECT array_agg(split_part(tok, '=', 1) ORDER BY split_part(tok, '=', 1))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         ) = ARRAY['s1', 's2', 's3']
         AND NOT EXISTS (
           SELECT 1
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
             WHERE split_part(tok, '=', 2) NOT IN (
               SELECT c ->> 'key' FROM jsonb_array_elements(i.payload -> 'cueOptions') c
             )
         )
       );
      SELECT 'bad_story_order=' || count(*) FROM public.ppg_game_items i
       JOIN public.ppg_games g ON g.game_key = i.game_key
       WHERE g.template = 'story_order' AND NOT (
         i.payload ->> 'kind' = 'story_order'
         AND length(btrim(coalesce(i.payload ->> 'scene_title_th', ''))) > 0
         AND jsonb_typeof(i.payload -> 'slots') = 'array'
         AND jsonb_array_length(i.payload -> 'slots') BETWEEN 4 AND 6
         AND jsonb_typeof(i.payload -> 'cards') = 'array'
         AND jsonb_array_length(i.payload -> 'cards') = jsonb_array_length(i.payload -> 'slots')
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'slots') s
             WHERE (s ->> 'key') ~ '^s[1-9][0-9]*$'
               AND length(btrim(coalesce(s ->> 'label_th', ''))) > 0
         ) = jsonb_array_length(i.payload -> 'slots')
         AND (
           SELECT count(DISTINCT s ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'slots') s
         ) = jsonb_array_length(i.payload -> 'slots')
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'cards') c
             WHERE (c ->> 'key') ~ '^[a-z0-9_]+$'
               AND length(btrim(coalesce(c ->> 'text_th', ''))) > 0
         ) = jsonb_array_length(i.payload -> 'cards')
         AND (
           SELECT count(DISTINCT c ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'cards') c
         ) = jsonb_array_length(i.payload -> 'cards')
         AND i.check_answer_key ~ '^s[1-9][0-9]*=[a-z0-9_]+([|]s[1-9][0-9]*=[a-z0-9_]+)*$'
         AND i.check_answer_key = (
           SELECT string_agg(tok, '|' ORDER BY split_part(tok, '=', 1))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         )
         AND (
           SELECT array_agg(split_part(tok, '=', 1) ORDER BY split_part(tok, '=', 1))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         ) = (
           SELECT array_agg(s ->> 'key' ORDER BY s ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'slots') s
         )
         AND (
           SELECT count(DISTINCT split_part(tok, '=', 2))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         ) = jsonb_array_length(i.payload -> 'cards')
         AND (
           SELECT array_agg(DISTINCT split_part(tok, '=', 2) ORDER BY split_part(tok, '=', 2))
             FROM unnest(string_to_array(i.check_answer_key, '|')) tok
         ) = (
           SELECT array_agg(c ->> 'key' ORDER BY c ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'cards') c
         )
       );
      SELECT 'bad_hotspot=' || count(*) FROM public.ppg_game_items i
       JOIN public.ppg_games g ON g.game_key = i.game_key
       WHERE g.template = 'hotspot' AND NOT (
         i.payload ->> 'kind' = 'hotspot'
         AND (i.payload ->> 'surface') IN ('ribbon', 'smartart', 'table', 'delivery')
         AND length(btrim(coalesce(i.payload ->> 'headline_th', ''))) > 0
         AND jsonb_typeof(i.payload -> 'groups') = 'array'
         AND jsonb_array_length(i.payload -> 'groups') BETWEEN 1 AND 3
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'groups') grp
             WHERE (grp ->> 'key') ~ '^[a-z0-9_]+$'
               AND length(btrim(coalesce(grp ->> 'label_th', ''))) > 0
               AND jsonb_typeof(grp -> 'hotspots') = 'array'
               AND jsonb_array_length(grp -> 'hotspots') > 0
               AND (
                 SELECT count(*)
                   FROM jsonb_array_elements(grp -> 'hotspots') h
                   WHERE (h ->> 'key') ~ '^[a-z0-9_]+$'
                     AND length(btrim(coalesce(h ->> 'label_th', ''))) > 0
               ) = jsonb_array_length(grp -> 'hotspots')
         ) = jsonb_array_length(i.payload -> 'groups')
         AND (
           SELECT count(DISTINCT grp ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'groups') grp
         ) = jsonb_array_length(i.payload -> 'groups')
         AND (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'groups') grp,
                  jsonb_array_elements(grp -> 'hotspots') h
         ) BETWEEN 4 AND 8
         AND (
           SELECT count(DISTINCT h ->> 'key')
             FROM jsonb_array_elements(i.payload -> 'groups') grp,
                  jsonb_array_elements(grp -> 'hotspots') h
         ) = (
           SELECT count(*)
             FROM jsonb_array_elements(i.payload -> 'groups') grp,
                  jsonb_array_elements(grp -> 'hotspots') h
         )
         AND i.check_answer_key ~ '^pick=[a-z0-9_]+$'
         AND substring(i.check_answer_key from '^pick=([a-z0-9_]+)$') IN (
           SELECT h ->> 'key'
             FROM jsonb_array_elements(i.payload -> 'groups') grp,
                  jsonb_array_elements(grp -> 'hotspots') h
         )
       );
      SELECT 'seed_markers=' || count(*) FROM public.ppg_game_items
        WHERE prompt_th ~* 'placeholder[[:space:]]*[-_]?[[:space:]]*(question|[0-9]+)'
           OR payload::text ~* 'placeholder[[:space:]]*[-_]?[[:space:]]*(question|[0-9]+)'
           OR explanation_th ~* 'placeholder[[:space:]]*[-_]?[[:space:]]*(question|[0-9]+)';
    `)
    expect(lineValue(out, 'games')).toBe('9')
    expect(lineValue(out, 'game_keys')).toBe(
      'chapter-04-text-doctor:slide_clinic:chapter-04,chapter-06-chart-match:chart_lab:chapter-06,chapter-08-timing-director:stage_cue:chapter-08,chapter-01-slide-storyline:story_order:chapter-01,chapter-02-storyboard-builder:story_order:chapter-02,chapter-03-ribbon-rush:hotspot:chapter-03,chapter-05-object-fixer:slide_clinic:chapter-05,chapter-07-diagram-detective:hotspot:chapter-07,chapter-09-presentation-day:hotspot:chapter-09',
    )
    expect(lineValue(out, 'items')).toBe('54')
    expect(lineValue(out, 'bad_counts')).toBe('0')
    expect(lineValue(out, 'empty_copy')).toBe('0')
    expect(lineValue(out, 'empty_items')).toBe('0')
    expect(lineValue(out, 'payload_key_leak')).toBe('0')
    expect(lineValue(out, 'bad_slide_clinic')).toBe('0')
    expect(lineValue(out, 'bad_chart_lab')).toBe('0')
    expect(lineValue(out, 'bad_stage_cue')).toBe('0')
    expect(lineValue(out, 'bad_story_order')).toBe('0')
    expect(lineValue(out, 'bad_hotspot')).toBe('0')
    expect(lineValue(out, 'seed_markers')).toBe('0')
  },
)

test(
  'Start RPC: gated learner gets options/cards but no answer keys or explanations; direct item SELECT is denied',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        SELECT 'td=' || ppg_game_start('${GAME.textDoctor}')::text;
        SELECT 'cm=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'tdr=' || ppg_game_start('${GAME.timingDirector}')::text;
        SAVEPOINT item_read;
        SELECT count(*) FROM public.ppg_game_items;
        ROLLBACK TO SAVEPOINT item_read;
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    const td = lineValue(out, 'td')
    const cm = lineValue(out, 'cm')
    const tdr = lineValue(out, 'tdr')
    for (const payload of [td, cm, tdr]) {
      expect(payload).toContain('"status": "ok"')
      expect(payload).toContain('"xp_per_clear": 10')
      expect(payload).toContain('"daily_cap": 50')
      expect(payload).toContain('"daily_xp": 0')
      expect(payload).toContain('"cleared": false')
      expect(payload).toContain('"attempts": 0')
      expect(payload).toContain('"best": {"score": 0, "stars": 0}')
      expect(payload).not.toContain('check_answer_key')
      expect(payload).not.toContain('explanation_th')
      expect(payload).not.toContain('answer_key')
      expect(payload).not.toContain('is_correct')
    }
    expect(td).toContain('"slide"')
    expect(td).toContain('"zones"')
    expect(td).toContain('"tools"')
    expect(cm).toContain('"data"')
    expect(cm).toContain('"chartOptions"')
    expect(cm).toContain('"elementOptions"')
    expect(tdr).toContain('"scene"')
    expect(tdr).toContain('"slots"')
    expect(tdr).toContain('"cueOptions"')
    expect(td).toContain('"order_index": 1')
    expect(td).toContain('"prompt_th"')
    expect(out).toContain('permission denied for table ppg_game_items')
    expect(lineValue(out, 'attempts')).toBe('0')
    expect(lineValue(out, 'ledger')).toBe('0')
  },
)

test(
  'Game check RPC: correct/wrong reveal the submitted item answer + explanation without writes or start changes',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        SELECT 'start_before=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'chart_correct=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=line|elements=axis_titles+title')::text;
        SELECT 'chart_wrong=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        SELECT 'chart_trim=' || ppg_game_check_item('${GAME.chartMatch}', 4, '  type=scatter|elements=axis_titles+title  ')::text;
        SELECT 'chart_six=' || ppg_game_check_item('${GAME.chartMatch}', 6, 'type=pie|elements=data_labels+legend+title')::text;
        SELECT 'slide_correct=' || ppg_game_check_item('${GAME.textDoctor}', 1, 'z1=c|z2=e')::text;
        SELECT 'slide_wrong=' || ppg_game_check_item('${GAME.textDoctor}', 1, 'z1=a|z2=b')::text;
        SELECT 'cue_correct=' || ppg_game_check_item('${GAME.timingDirector}', 1, 's1=fade_in|s2=pulse|s3=exit_zoom')::text;
        SELECT 'cue_wrong=' || ppg_game_check_item('${GAME.timingDirector}', 1, 's1=pulse|s2=fade_in|s3=pulse')::text;
        SELECT 'start_after=' || ppg_game_start('${GAME.chartMatch}')::text;
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    const chartCorrect = jsonProbe(out, 'chart_correct')
    expect(chartCorrect).toMatchObject({
      ok: true,
      correct: true,
      correct_answer: 'type=line|elements=axis_titles+title',
    })
    expect(typeof chartCorrect.explanation_th).toBe('string')
    expect(chartCorrect.explanation_th.length).toBeGreaterThan(0)
    expect(Object.keys(chartCorrect).sort()).toEqual([
      'correct',
      'correct_answer',
      'explanation_th',
      'ok',
    ])
    expect(chartCorrect.correct_answer).not.toContain('type=pie')
    expect(chartCorrect.explanation_th).not.toContain('data_labels+legend+title')

    const chartWrong = jsonProbe(out, 'chart_wrong')
    expect(chartWrong).toMatchObject({
      ok: true,
      correct: false,
      correct_answer: 'type=line|elements=axis_titles+title',
    })
    expect(chartWrong.explanation_th).toBe(chartCorrect.explanation_th)

    const chartTrim = jsonProbe(out, 'chart_trim')
    expect(chartTrim).toMatchObject({
      ok: true,
      correct: true,
      correct_answer: 'type=scatter|elements=axis_titles+title',
    })
    expect(typeof chartTrim.explanation_th).toBe('string')
    expect(chartTrim.explanation_th.length).toBeGreaterThan(0)
    expect(jsonProbe(out, 'chart_six')).toMatchObject({
      ok: true,
      correct: true,
      correct_answer: 'type=pie|elements=data_labels+legend+title',
    })
    expect(jsonProbe(out, 'slide_correct')).toMatchObject({
      ok: true,
      correct: true,
      correct_answer: 'z1=c|z2=e',
    })
    expect(jsonProbe(out, 'slide_wrong')).toMatchObject({
      ok: true,
      correct: false,
      correct_answer: 'z1=c|z2=e',
    })
    expect(jsonProbe(out, 'cue_correct')).toMatchObject({
      ok: true,
      correct: true,
      correct_answer: 's1=fade_in|s2=pulse|s3=exit_zoom',
    })
    expect(jsonProbe(out, 'cue_wrong')).toMatchObject({
      ok: true,
      correct: false,
      correct_answer: 's1=fade_in|s2=pulse|s3=exit_zoom',
    })

    const startBefore = lineValue(out, 'start_before')
    const startAfter = lineValue(out, 'start_after')
    expect(startBefore.length).toBeGreaterThan(0)
    expect(startAfter).toBe(startBefore)
    expect(startBefore).not.toContain('check_answer_key')
    expect(startBefore).not.toContain('explanation_th')
    expect(startBefore).not.toContain('answer_key')
    expect(startBefore).not.toContain('is_correct')
    expect(lineValue(out, 'attempts')).toBe('0')
    expect(lineValue(out, 'ledger')).toBe('0')
  },
)

test(
  'Story-order and hotspot templates: check, submit, placeholders and syntax validation',
  { skip: !hasLocalStack },
  () => {
    const placeholderStory = {
      '1': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong|s5=__wrong',
      '2': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong',
      '3': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong|s5=__wrong',
      '4': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong|s5=__wrong',
      '5': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong',
      '6': 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong|s5=__wrong',
    }
    const placeholderHotspot = {
      '1': 'pick=__wrong',
      '2': 'pick=__wrong',
      '3': 'pick=__wrong',
      '4': 'pick=__wrong',
      '5': 'pick=__wrong',
      '6': 'pick=__wrong',
    }
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        SELECT 'story_start=' || ppg_game_start('${GAME.storyOrder}')::text;
        SELECT 'hotspot_start=' || ppg_game_start('${GAME.ribbonRush}')::text;
        SELECT 'story_check_ok=' || ppg_game_check_item('${GAME.storyOrder}', 1, '${CORRECT.storyOrder['1']}')::text;
        SELECT 'story_check_wrong=' || ppg_game_check_item('${GAME.storyOrder}', 1, 's1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong|s5=__wrong')::text;
        SELECT 'story_check_bad=' || ppg_game_check_item('${GAME.storyOrder}', 1, 's1=a;s2=b')::text;
        SELECT 'hotspot_check_ok=' || ppg_game_check_item('${GAME.ribbonRush}', 1, '${CORRECT.ribbonRush['1']}')::text;
        SELECT 'hotspot_check_wrong=' || ppg_game_check_item('${GAME.ribbonRush}', 1, 'pick=__wrong')::text;
        SELECT 'hotspot_check_bad=' || ppg_game_check_item('${GAME.ribbonRush}', 1, 'table')::text;
        SELECT 'object_check_bad=' || ppg_game_check_item('${GAME.objectFixer}', 1, 'pick=table')::text;
        ${submit('story_placeholder', GAME.storyOrder, placeholderStory, { mode: 'challenge', duration: 120000 })}
        ${submit('hotspot_placeholder', GAME.ribbonRush, placeholderHotspot, { mode: 'challenge', duration: 120000 })}
        ${submit('story_perfect', GAME.storyOrder, CORRECT.storyOrder)}
        ${submit('hotspot_perfect', GAME.ribbonRush, CORRECT.ribbonRush)}
        ${submit('m_story_bad', GAME.storyOrder, { ...CORRECT.storyOrder, '1': 's1=a;s2=b' })}
        ${submit('m_hotspot_bad', GAME.ribbonRush, { ...CORRECT.ribbonRush, '1': 'table' })}
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    const storyStart = lineValue(out, 'story_start')
    const hotspotStart = lineValue(out, 'hotspot_start')
    expect(storyStart).toContain('"status": "ok"')
    expect(storyStart).toContain('"template": "story_order"')
    expect(storyStart).toContain('"kind": "story_order"')
    expect(storyStart).toContain('"slots"')
    expect(storyStart).toContain('"cards"')
    expect(hotspotStart).toContain('"status": "ok"')
    expect(hotspotStart).toContain('"template": "hotspot"')
    expect(hotspotStart).toContain('"kind": "hotspot"')
    expect(hotspotStart).toContain('"surface": "ribbon"')
    for (const start of [storyStart, hotspotStart]) {
      expect(start).not.toContain('check_answer_key')
      expect(start).not.toContain('explanation_th')
      expect(start).not.toContain('answer_key')
      expect(start).not.toContain('is_correct')
    }

    const storyCheckOk = jsonProbe(out, 'story_check_ok')
    expect(storyCheckOk).toMatchObject({
      ok: true,
      correct: true,
      correct_answer: CORRECT.storyOrder['1'],
    })
    expect(typeof storyCheckOk.explanation_th).toBe('string')
    expect(storyCheckOk.explanation_th.length).toBeGreaterThan(0)
    expect(jsonProbe(out, 'story_check_wrong')).toMatchObject({
      ok: true,
      correct: false,
      correct_answer: CORRECT.storyOrder['1'],
    })
    expect(jsonProbe(out, 'hotspot_check_ok')).toMatchObject({
      ok: true,
      correct: true,
      correct_answer: 'pick=table',
    })
    expect(jsonProbe(out, 'hotspot_check_wrong')).toMatchObject({
      ok: true,
      correct: false,
      correct_answer: 'pick=table',
    })
    for (const label of ['story_check_bad', 'hotspot_check_bad', 'object_check_bad']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'invalid_input',
        detail: 'invalid_answer_format',
      })
    }

    for (const label of ['story_placeholder', 'hotspot_placeholder']) {
      const result = jsonProbe(out, label)
      expect(result, label).toMatchObject({
        ok: true,
        score: 200,
        accuracy: 0,
        stars: 1,
        correct_count: 0,
        total_items: 6,
        longest_streak: 0,
        passed: false,
        reward: { xp_awarded: 0, daily_xp: 0, daily_cap: 50, reason: 'not_cleared' },
      })
      expect(result.feedback, label).toHaveLength(6)
    }
    expect(jsonProbe(out, 'story_placeholder').feedback[1]).toMatchObject({
      order_index: 2,
      correct: false,
      correct_answer: CORRECT.storyOrder['2'],
    })
    expect(jsonProbe(out, 'hotspot_placeholder').feedback[0]).toMatchObject({
      order_index: 1,
      correct: false,
      correct_answer: 'pick=table',
    })

    expect(jsonProbe(out, 'story_perfect')).toMatchObject({
      ok: true,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 6,
      total_items: 6,
      longest_streak: 6,
      passed: true,
      reward: { xp_awarded: 10, daily_xp: 10, daily_cap: 50, reason: 'first_clear' },
    })
    expect(jsonProbe(out, 'hotspot_perfect')).toMatchObject({
      ok: true,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 6,
      total_items: 6,
      longest_streak: 6,
      passed: true,
      reward: { xp_awarded: 10, daily_xp: 20, daily_cap: 50, reason: 'first_clear' },
    })
    for (const label of ['m_story_bad', 'm_hotspot_bad']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'invalid_input',
        detail: 'invalid_answer_format',
      })
    }
    expect(lineValue(out, 'attempts')).toBe('4')
    expect(lineValue(out, 'ledger')).toBe('2')
  },
)

test(
  'Game check RPC: invalid inputs, missing items and unavailable games return stable errors without writes',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_games
          (game_key, chapter_key, template, title_th, description_th, publication_state, order_index)
        VALUES
          ('chapter-04-empty-check', 'chapter-04', 'chart_lab', 'empty', 'empty', 'published', 90),
          ('chapter-04-branch-check', 'chapter-04', 'scenario_branch', 'branch', 'branch', 'published', 91);
        INSERT INTO public.ppg_game_items
          (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th)
        VALUES
          ('chapter-04-branch-check', 1, 'prompt', '{}'::jsonb, 'x', 'why');
        ${asRole('learner', ids.learner2)}
        SELECT 'bad_key=' || ppg_game_check_item('Bad Key', 1, 'type=column|elements=')::text;
        SELECT 'blank_key=' || ppg_game_check_item('', 1, 'type=column|elements=')::text;
        SELECT 'idx_zero=' || ppg_game_check_item('${GAME.chartMatch}', 0, 'type=column|elements=')::text;
        SELECT 'idx_51=' || ppg_game_check_item('${GAME.chartMatch}', 51, 'type=column|elements=')::text;
        SELECT 'idx_null=' || ppg_game_check_item('${GAME.chartMatch}', null, 'type=column|elements=')::text;
        SELECT 'idx_missing=' || ppg_game_check_item('${GAME.chartMatch}', 7, 'type=column|elements=')::text;
        SELECT 'idx_50=' || ppg_game_check_item('${GAME.chartMatch}', 50, 'type=column|elements=')::text;
        SELECT 'ans_null=' || ppg_game_check_item('${GAME.chartMatch}', 1, null)::text;
        SELECT 'ans_blank=' || ppg_game_check_item('${GAME.chartMatch}', 1, '   ')::text;
        SELECT 'ans_long=' || ppg_game_check_item('${GAME.chartMatch}', 1, repeat('a', 513))::text;
        SELECT 'ans_ctrl=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=' || chr(1))::text;
        SELECT 'ans_tab=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=' || chr(9) || 'x')::text;
        SELECT 'ans_del=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=' || chr(127))::text;
        SELECT 'ans_chart_sep=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=title,legend')::text;
        SELECT 'ans_slide=' || ppg_game_check_item('${GAME.textDoctor}', 1, 'z1=C|z2=e')::text;
        SELECT 'ans_cue=' || ppg_game_check_item('${GAME.timingDirector}', 1, 's1=fade_in;s2=pulse;s3=exit_zoom')::text;
        SELECT 'empty_game=' || ppg_game_check_item('chapter-04-empty-check', 1, 'type=column|elements=')::text;
        SELECT 'branch=' || ppg_game_check_item('chapter-04-branch-check', 1, 'x')::text;
        SELECT 'missing_game=' || ppg_game_check_item('chapter-99-not-a-game', 1, 'type=column|elements=')::text;
        RESET ROLE;
        UPDATE public.ppg_games SET publication_state = 'draft' WHERE game_key = '${GAME.chartMatch}';
        ${asRole('learner', ids.learner2)}
        SELECT 'draft_game=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        UPDATE public.ppg_games SET publication_state = 'published' WHERE game_key = '${GAME.chartMatch}';
        UPDATE public.ppg_modules SET publication_state = 'draft' WHERE module_key = 'chapter-06';
        ${asRole('learner', ids.learner2)}
        SELECT 'draft_chapter=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        UPDATE public.ppg_modules SET publication_state = 'published' WHERE module_key = 'chapter-06';
        UPDATE public.ppg_courses SET is_active = false WHERE course_key = (
          SELECT course_key FROM public.ppg_modules WHERE module_key = 'chapter-06'
        );
        ${asRole('learner', ids.learner2)}
        SELECT 'inactive_course=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    for (const label of ['bad_key', 'blank_key']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'invalid_input',
        detail: 'invalid_game_key',
      })
    }
    for (const label of ['idx_zero', 'idx_51', 'idx_null']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'invalid_input',
        detail: 'invalid_item',
      })
    }
    for (const label of ['idx_missing', 'idx_50']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'not_found',
        detail: 'invalid_item',
      })
    }
    for (const label of [
      'ans_null',
      'ans_blank',
      'ans_long',
      'ans_ctrl',
      'ans_tab',
      'ans_del',
      'ans_chart_sep',
      'ans_slide',
      'ans_cue',
    ]) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'invalid_input',
        detail: 'invalid_answer_format',
      })
    }
    expect(jsonProbe(out, 'empty_game')).toEqual({
      ok: false,
      status: 'not_found',
      detail: 'game_empty',
    })
    expect(jsonProbe(out, 'branch')).toEqual({
      ok: false,
      status: 'error',
      detail: 'unsupported_template',
    })
    for (const label of ['missing_game', 'draft_game', 'draft_chapter', 'inactive_course']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    expect(lineValue(out, 'attempts')).toBe('0')
    expect(lineValue(out, 'ledger')).toBe('0')
  },
)

test(
  'Game check RPC role and gate denials: teacher/admin, ungated, revoked and subject-less callers are denied',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('teacher', ids.teacher)}
        SELECT 'teacher=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        ${asRole('admin', ids.admin)}
        SELECT 'admin=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        UPDATE public.ppg_profiles SET consent = false WHERE id = '${ids.learner2}';
        ${asRole('learner', ids.learner2)}
        SELECT 'no_consent=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        UPDATE public.ppg_profiles SET consent = true, prettest_unlocked_override = false
          WHERE id = '${ids.learner2}';
        DELETE FROM public.ppg_pretest_responses WHERE learner_id = '${ids.learner2}';
        ${asRole('learner', ids.learner2)}
        SELECT 'no_pretest=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        UPDATE public.ppg_profiles SET consent = true, prettest_unlocked_override = true,
          session_revoked_at = date_trunc('second', now())
          WHERE id = '${ids.learner2}';
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"learner","sub":"${ids.learner2}","iat":1}';
        SELECT 'revoked=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{}';
        SELECT 'no_uid=' || ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=')::text;
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    for (const label of ['teacher', 'admin']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'denied',
        detail: 'forbidden',
      })
    }
    for (const label of ['no_consent', 'no_pretest']) {
      expect(jsonProbe(out, label), label).toEqual({
        ok: false,
        status: 'denied',
        detail: 'gate_closed',
      })
    }
    expect(jsonProbe(out, 'revoked')).toEqual({
      ok: false,
      status: 'denied',
      detail: 'forbidden',
    })
    expect(jsonProbe(out, 'no_uid')).toEqual({
      ok: false,
      status: 'unauthorized',
      detail: 'unauthorized',
    })
    expect(lineValue(out, 'attempts')).toBe('0')
    expect(lineValue(out, 'ledger')).toBe('0')
  },
)

test(
  'Server scoring: pass boundary 600, stars, accuracy, longest streak, personal best, template syntax, tamper rejection',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        ${submit('chart_wrong', GAME.chartMatch, { '1': 'type=column|elements=', '2': 'type=column|elements=', '3': 'type=column|elements=', '4': 'type=column|elements=', '5': 'type=column|elements=', '6': 'type=column|elements=' })}
        ${submit('chart_600', GAME.chartMatch, { '1': CORRECT.chartMatch['1'], '2': CORRECT.chartMatch['2'], '3': CORRECT.chartMatch['3'], '4': 'type=column|elements=', '5': 'type=column|elements=', '6': 'type=column|elements=' })}
        ${submit('chart_867', GAME.chartMatch, { '1': 'type=column|elements=', '2': CORRECT.chartMatch['2'], '3': CORRECT.chartMatch['3'], '4': CORRECT.chartMatch['4'], '5': CORRECT.chartMatch['5'], '6': CORRECT.chartMatch['6'] })}
        ${submit('chart_streak1', GAME.chartMatch, { '1': CORRECT.chartMatch['1'], '2': 'type=column|elements=', '3': CORRECT.chartMatch['3'], '4': 'type=column|elements=', '5': CORRECT.chartMatch['5'], '6': 'type=column|elements=' })}
        ${submit('chart_1000', GAME.chartMatch, CORRECT.chartMatch)}
        ${submit('timing_1000', GAME.timingDirector, CORRECT.timingDirector)}
        ${submit('timing_867', GAME.timingDirector, {
          ...CORRECT.timingDirector,
          '1': 's1=pulse|s2=exit_zoom|s3=fade_in',
        })}
        ${submit('td_1000', GAME.textDoctor, CORRECT.textDoctor)}
        -- malformed / tampered answers must return stable errors, not 500s
        SELECT 'm_array=' || ppg_game_submit('${GAME.chartMatch}', '[]'::jsonb)::text;
        SELECT 'm_missing=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"a"}'::jsonb)::text;
        SELECT 'm_extra=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"a","2":"a","3":"a","4":"b","5":"a","6":"c","7":"a"}'::jsonb)::text;
        SELECT 'm_score=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"a","2":"a","3":"a","4":"b","5":"a","6":"c","score":"1000"}'::jsonb)::text;
        SELECT 'm_type=' || ppg_game_submit('${GAME.chartMatch}', '{"1":1,"2":"a","3":"a","4":"b","5":"a","6":"c"}'::jsonb)::text;
        SELECT 'm_choice=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"z","2":"a","3":"a","4":"b","5":"a","6":"c"}'::jsonb)::text;
        SELECT 'm_empty=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"","2":"a","3":"a","4":"b","5":"a","6":"c"}'::jsonb)::text;
        SELECT 'm_blank=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"   ","2":"a","3":"a","4":"b","5":"a","6":"c"}'::jsonb)::text;
        SELECT 'm_long=' || ppg_game_submit('${GAME.chartMatch}', jsonb_build_object('1', repeat('a', 513), '2', 'a', '3', 'a', '4', 'b', '5', 'a', '6', 'c'))::text;
        SELECT 'm_ctrl=' || ppg_game_submit('${GAME.chartMatch}', jsonb_build_object('1', 'a' || chr(1), '2', 'a', '3', 'a', '4', 'b', '5', 'a', '6', 'c'))::text;
        SELECT 'm_ctrl_tab=' || ppg_game_submit('${GAME.chartMatch}', jsonb_build_object('1', 'a' || chr(9) || 'b', '2', 'a', '3', 'a', '4', 'b', '5', 'a', '6', 'c'))::text;
        SELECT 'm_ctrl_del=' || ppg_game_submit('${GAME.chartMatch}', jsonb_build_object('1', 'a' || chr(127), '2', 'a', '3', 'a', '4', 'b', '5', 'a', '6', 'c'))::text;
        SELECT 'm_many=' || ppg_game_submit('${GAME.chartMatch}', (select jsonb_object_agg(i::text, 'a'::text) from generate_series(1, 51) i))::text;
        SELECT 'm_chart_nosep=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"type=line","2":"type=pie|elements=legend+title","3":"type=column|elements=data_labels+title","4":"type=scatter|elements=axis_titles+title","5":"type=line|elements=","6":"type=pie|elements=data_labels+legend+title"}'::jsonb)::text;
        SELECT 'm_chart_space=' || ppg_game_submit('${GAME.chartMatch}', '{"1":"type=line|elements=title, legend","2":"type=pie|elements=legend+title","3":"type=column|elements=data_labels+title","4":"type=scatter|elements=axis_titles+title","5":"type=line|elements=","6":"type=pie|elements=data_labels+legend+title"}'::jsonb)::text;
        SELECT 'm_cue_semicolon=' || ppg_game_submit('${GAME.timingDirector}', '{"1":"s1=fade_in;s2=pulse;s3=exit_zoom","2":"s1=transition_fade|s2=transition_wipe|s3=transition_zoom","3":"s1=motion_path|s2=trigger_pop|s3=pulse","4":"s1=chart_by_series|s2=chart_as_one|s3=fade_in","5":"s1=smartart_wipe|s2=smartart_one_by_one|s3=pulse","6":"s1=audio_pop|s2=video_trigger_fade|s3=slide_exit"}'::jsonb)::text;
        SELECT 'm_cue_upper=' || ppg_game_submit('${GAME.timingDirector}', '{"1":"s1=FADE|s2=pulse|s3=exit_zoom","2":"s1=transition_fade|s2=transition_wipe|s3=transition_zoom","3":"s1=motion_path|s2=trigger_pop|s3=pulse","4":"s1=chart_by_series|s2=chart_as_one|s3=fade_in","5":"s1=smartart_wipe|s2=smartart_one_by_one|s3=pulse","6":"s1=audio_pop|s2=video_trigger_fade|s3=slide_exit"}'::jsonb)::text;
        SELECT 'm_cue_missing_s=' || ppg_game_submit('${GAME.timingDirector}', '{"1":"x1=fade_in|x2=pulse|x3=exit_zoom","2":"s1=transition_fade|s2=transition_wipe|s3=transition_zoom","3":"s1=motion_path|s2=trigger_pop|s3=pulse","4":"s1=chart_by_series|s2=chart_as_one|s3=fade_in","5":"s1=smartart_wipe|s2=smartart_one_by_one|s3=pulse","6":"s1=audio_pop|s2=video_trigger_fade|s3=slide_exit"}'::jsonb)::text;
        SELECT 'm_cue_mismatch=' || ppg_game_submit('${GAME.timingDirector}', '{"1":"s1=pulse|s2=exit_zoom|s3=fade_in","2":"s1=transition_fade|s2=transition_wipe|s3=transition_zoom","3":"s1=motion_path|s2=trigger_pop|s3=pulse","4":"s1=chart_by_series|s2=chart_as_one|s3=fade_in","5":"s1=smartart_wipe|s2=smartart_one_by_one|s3=pulse","6":"s1=audio_pop|s2=video_trigger_fade|s3=slide_exit"}'::jsonb)::text;
        SELECT 'm_mode=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)}, 'speedrun', null)::text;
        SELECT 'm_duration=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)}, 'practice', -1)::text;
        SELECT 'm_key=' || ppg_game_submit('bad key', ${answersLit(CORRECT.chartMatch)})::text;
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )

    const wrong = jsonProbe(out, 'chart_wrong')
    expect(wrong).toMatchObject({
      ok: true,
      score: 200,
      accuracy: 0,
      stars: 1,
      correct_count: 0,
      total_items: 6,
      longest_streak: 0,
      passed: false,
    })
    expect(wrong.best).toEqual({ score: 200, stars: 1, is_personal_best: true })
    expect(wrong.reward).toMatchObject({ xp_awarded: 0, daily_xp: 0, reason: 'not_cleared' })

    const boundary = jsonProbe(out, 'chart_600')
    expect(boundary).toMatchObject({
      ok: true,
      score: 600,
      accuracy: 0.5,
      stars: 1,
      correct_count: 3,
      longest_streak: 3,
      passed: true,
    })
    expect(boundary.best).toEqual({ score: 600, stars: 1, is_personal_best: true })
    expect(boundary.reward).toMatchObject({ xp_awarded: 10, daily_xp: 10, reason: 'first_clear' })

    const fiveOfSix = jsonProbe(out, 'chart_867')
    expect(fiveOfSix).toMatchObject({
      ok: true,
      score: 867,
      accuracy: 0.8333,
      stars: 2,
      correct_count: 5,
      longest_streak: 5,
      passed: true,
    })
    expect(fiveOfSix.best).toEqual({ score: 867, stars: 2, is_personal_best: true })
    expect(fiveOfSix.reward).toMatchObject({ xp_awarded: 0, daily_xp: 10, reason: 'replay' })

    const streakOne = jsonProbe(out, 'chart_streak1')
    expect(streakOne).toMatchObject({
      ok: true,
      score: 567,
      stars: 1,
      correct_count: 3,
      longest_streak: 1,
      passed: false,
    })
    expect(streakOne.best).toEqual({ score: 867, stars: 2, is_personal_best: false })

    const perfect = jsonProbe(out, 'chart_1000')
    expect(perfect).toMatchObject({
      ok: true,
      score: 1000,
      accuracy: 1,
      stars: 3,
      correct_count: 6,
      longest_streak: 6,
      passed: true,
    })
    expect(perfect.best).toEqual({ score: 1000, stars: 3, is_personal_best: true })
    expect(perfect.feedback).toHaveLength(6)
    expect(perfect.feedback[0]).toMatchObject({ order_index: 1, correct: true, correct_answer: 'type=line|elements=axis_titles+title' })
    expect(typeof perfect.feedback[0].explanation_th).toBe('string')
    expect(perfect.feedback[0].explanation_th.length).toBeGreaterThan(0)

    const timingPerfect = jsonProbe(out, 'timing_1000')
    expect(timingPerfect).toMatchObject({ ok: true, score: 1000, stars: 3, passed: true })
    const timingFive = jsonProbe(out, 'timing_867')
    expect(timingFive).toMatchObject({
      ok: true,
      score: 867,
      stars: 2,
      passed: true,
      correct_count: 5,
    })
    expect(timingFive.feedback[0]).toMatchObject({
      correct: false,
      correct_answer: 's1=fade_in|s2=pulse|s3=exit_zoom',
    })
    expect(jsonProbe(out, 'td_1000')).toMatchObject({ ok: true, score: 1000, stars: 3 })

    for (const [label, detail] of [
      ['m_array', 'invalid_answers'],
      ['m_missing', 'incomplete_answers'],
      ['m_extra', 'unknown_answers'],
      ['m_score', 'unknown_answers'],
      ['m_type', 'invalid_answer_format'],
      ['m_choice', 'invalid_answer_format'],
      ['m_empty', 'invalid_answer_format'],
      ['m_blank', 'invalid_answer_format'],
      ['m_long', 'invalid_answer_format'],
      ['m_ctrl', 'invalid_answer_format'],
      ['m_ctrl_tab', 'invalid_answer_format'],
      ['m_ctrl_del', 'invalid_answer_format'],
      ['m_many', 'invalid_answers'],
      ['m_chart_nosep', 'invalid_answer_format'],
      ['m_chart_space', 'invalid_answer_format'],
      ['m_cue_semicolon', 'invalid_answer_format'],
      ['m_cue_upper', 'invalid_answer_format'],
      ['m_cue_missing_s', 'invalid_answer_format'],
      ['m_mode', 'invalid_mode'],
      ['m_duration', 'invalid_duration'],
      ['m_key', 'invalid_game_key'],
    ] as const) {
      expect(jsonProbe(out, label), label).toMatchObject({
        ok: false,
        status: 'invalid_input',
        detail,
      })
    }
    expect(jsonProbe(out, 'm_cue_mismatch')).toMatchObject({
      ok: true,
      correct_count: 5,
      passed: true,
    })
    // 5 chart attempts + 3 timing + 1 text doctor; malformed submissions added none.
    expect(lineValue(out, 'attempts')).toBe('9')
    // One first-clear ledger row per game from chart_600, timing_1000, td_1000.
    expect(lineValue(out, 'ledger')).toBe('3')
  },
)

test(
  'Rewards: first clear +10 ledger once, replay no extra XP, failed attempt no XP',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        ${submit('first', GAME.chartMatch, CORRECT.chartMatch)}
        ${submit('replay', GAME.chartMatch, CORRECT.chartMatch)}
        ${submit('second_game', GAME.textDoctor, CORRECT.textDoctor)}
        ${submit('failed', GAME.timingDirector, { '1': 's1=pulse|s2=exit_zoom|s3=fade_in', '2': 's1=transition_wipe|s2=transition_fade|s3=transition_zoom', '3': 's1=trigger_pop|s2=motion_path|s3=fade_in', '4': 's1=chart_as_one|s2=chart_by_series|s3=pulse', '5': 's1=smartart_one_by_one|s2=smartart_wipe|s3=fade_in', '6': 's1=video_trigger_fade|s2=audio_pop|s3=exit_zoom' })}
        RESET ROLE;
        SELECT 'rows=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
        SELECT 'sum=' || coalesce(sum(amount), 0) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
        SELECT 'refs=' || string_agg(event_ref, ',' ORDER BY event_ref) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}';
      ROLLBACK;`,
    )
    expect(jsonProbe(out, 'first').reward).toEqual({
      xp_awarded: 10,
      daily_xp: 10,
      daily_cap: 50,
      reason: 'first_clear',
    })
    expect(jsonProbe(out, 'replay').reward).toEqual({
      xp_awarded: 0,
      daily_xp: 10,
      daily_cap: 50,
      reason: 'replay',
    })
    expect(jsonProbe(out, 'second_game').reward).toEqual({
      xp_awarded: 10,
      daily_xp: 20,
      daily_cap: 50,
      reason: 'first_clear',
    })
    expect(jsonProbe(out, 'failed').reward).toEqual({
      xp_awarded: 0,
      daily_xp: 20,
      daily_cap: 50,
      reason: 'not_cleared',
    })
    expect(lineValue(out, 'rows')).toBe('2')
    expect(lineValue(out, 'sum')).toBe('20')
    expect(lineValue(out, 'refs')).toBe(`${GAME.textDoctor},${GAME.chartMatch}`)
    expect(lineValue(out, 'attempts')).toBe('4')
  },
)

test(
  'Rewards: 50 XP daily cap on the Asia/Bangkok calendar day; prior-day rows do not count',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at) VALUES
          ('${ids.learner2}', 'game_clear', 'prior-1', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'prior-2', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'prior-3', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'prior-4', 10, ${nowBangkokNoon});
        ${asRole('learner', ids.learner2)}
        SELECT 'start_daily=' || (ppg_game_start('${GAME.chartMatch}') -> 'reward' ->> 'daily_xp');
        ${submit('fifth', GAME.chartMatch, CORRECT.chartMatch)}
        ${submit('sixth', GAME.textDoctor, CORRECT.textDoctor)}
        ${submit('replay_at_cap', GAME.chartMatch, CORRECT.chartMatch)}
        RESET ROLE;
        SELECT 'rows=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
        SELECT 'sum=' || coalesce(sum(amount), 0) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}';
      ROLLBACK;`,
    )
    expect(lineValue(out, 'start_daily')).toBe('40')
    expect(jsonProbe(out, 'fifth').reward).toEqual({
      xp_awarded: 10,
      daily_xp: 50,
      daily_cap: 50,
      reason: 'first_clear',
    })
    expect(jsonProbe(out, 'sixth')).toMatchObject({ ok: true, score: 1000, passed: true })
    expect(jsonProbe(out, 'sixth').reward).toEqual({
      xp_awarded: 0,
      daily_xp: 50,
      daily_cap: 50,
      reason: 'daily_cap',
    })
    expect(jsonProbe(out, 'replay_at_cap').reward).toEqual({
      xp_awarded: 0,
      daily_xp: 50,
      daily_cap: 50,
      reason: 'replay',
    })
    expect(lineValue(out, 'rows')).toBe('5')
    expect(lineValue(out, 'sum')).toBe('50')
    expect(lineValue(out, 'attempts')).toBe('3')

    const priorDay = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at)
        VALUES
          ('${ids.learner2}', 'game_clear', 'yesterday-1', 10, ((now() at time zone 'Asia/Bangkok')::date - 1 + time '12:00') at time zone 'Asia/Bangkok'),
          ('${ids.learner2}', 'game_clear', 'yesterday-2', 10, ((now() at time zone 'Asia/Bangkok')::date - 1 + time '12:00') at time zone 'Asia/Bangkok'),
          ('${ids.learner2}', 'game_clear', 'yesterday-3', 10, ((now() at time zone 'Asia/Bangkok')::date - 1 + time '12:00') at time zone 'Asia/Bangkok'),
          ('${ids.learner2}', 'game_clear', 'yesterday-4', 10, ((now() at time zone 'Asia/Bangkok')::date - 1 + time '12:00') at time zone 'Asia/Bangkok'),
          ('${ids.learner2}', 'game_clear', 'yesterday-5', 10, ((now() at time zone 'Asia/Bangkok')::date - 1 + time '12:00') at time zone 'Asia/Bangkok');
        ${asRole('learner', ids.learner2)}
        ${submit('today', GAME.chartMatch, CORRECT.chartMatch)}
      ROLLBACK;`,
    )
    expect(jsonProbe(priorDay, 'today').reward).toEqual({
      xp_awarded: 10,
      daily_xp: 10,
      daily_cap: 50,
      reason: 'first_clear',
    })
  },
)

test(
  'The 50 XP cap can be reached by five distinct games; hit after five, not before',
  { skip: !hasLocalStack },
  () => {
    // Seed three distinct cleared games and fill the rest with 20 XP of prior
    // clears so the next new game is the fifth +10 and stays under the cap.
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at) VALUES
          ('${ids.learner2}', 'game_clear', 'prior-a', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'prior-b', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'prior-c', 10, ${nowBangkokNoon});
        ${asRole('learner', ids.learner2)}
        ${submit('fourth', GAME.chartMatch, CORRECT.chartMatch)}
        ${submit('fifth', GAME.timingDirector, CORRECT.timingDirector)}
        RESET ROLE;
        SELECT 'sum=' || coalesce(sum(amount), 0) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    expect(jsonProbe(out, 'fourth').reward).toMatchObject({
      xp_awarded: 10,
      daily_xp: 40,
      reason: 'first_clear',
    })
    expect(jsonProbe(out, 'fifth').reward).toMatchObject({
      xp_awarded: 10,
      daily_xp: 50,
      reason: 'first_clear',
    })
    expect(lineValue(out, 'sum')).toBe('50')
  },
)

test(
  'Role and gate denials: teacher, admin, revoked, ungated, and unpublished games are denied',
  { skip: !hasLocalStack },
  () => {
    const roleOut = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('teacher', ids.teacher)}
        SELECT 'teacher_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'teacher_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        ${asRole('admin', ids.admin)}
        SELECT 'admin_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'admin_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    expect(jsonProbe(roleOut, 'teacher_start')).toEqual({
      status: 'denied',
      detail: 'forbidden',
    })
    expect(jsonProbe(roleOut, 'teacher_submit')).toEqual({
      ok: false,
      status: 'denied',
      detail: 'forbidden',
    })
    expect(jsonProbe(roleOut, 'admin_start')).toEqual({
      status: 'denied',
      detail: 'forbidden',
    })
    expect(jsonProbe(roleOut, 'admin_submit')).toEqual({
      ok: false,
      status: 'denied',
      detail: 'forbidden',
    })
    expect(lineValue(roleOut, 'attempts')).toBe('0')
    expect(lineValue(roleOut, 'ledger')).toBe('0')

    const gateOut = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        UPDATE public.ppg_profiles SET consent = false WHERE id = '${ids.learner2}';
        ${asRole('learner', ids.learner2)}
        SELECT 'no_consent_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'no_consent_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        RESET ROLE;
        UPDATE public.ppg_profiles SET consent = true, prettest_unlocked_override = false WHERE id = '${ids.learner2}';
        DELETE FROM public.ppg_pretest_responses WHERE learner_id = '${ids.learner2}';
        ${asRole('learner', ids.learner2)}
        SELECT 'no_pretest_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'no_pretest_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        RESET ROLE;
        UPDATE public.ppg_profiles SET consent = true, prettest_unlocked_override = true, session_revoked_at = date_trunc('second', now())
          WHERE id = '${ids.learner2}';
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"learner","sub":"${ids.learner2}","iat":1}';
        SELECT 'revoked_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'revoked_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
      ROLLBACK;`,
    )
    for (const label of ['no_consent_start', 'no_pretest_start']) {
      expect(jsonProbe(gateOut, label), label).toEqual({
        status: 'denied',
        detail: 'gate_closed',
      })
    }
    // Revoked session is 'none' (not learner) so it hits forbidden.
    expect(jsonProbe(gateOut, 'revoked_start').detail).toBe('forbidden')
    for (const label of ['no_consent_submit', 'no_pretest_submit']) {
      expect(jsonProbe(gateOut, label), label).toEqual({
        ok: false,
        status: 'denied',
        detail: 'gate_closed',
      })
    }
    expect(jsonProbe(gateOut, 'revoked_submit').detail).toBe('forbidden')
    expect(lineValue(gateOut, 'attempts')).toBe('0')

    const unpublished = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        UPDATE public.ppg_games SET publication_state = 'draft' WHERE game_key = '${GAME.chartMatch}';
        UPDATE public.ppg_games SET publication_state = 'archived' WHERE game_key = '${GAME.textDoctor}';
        ${asRole('learner', ids.learner2)}
        SELECT 'draft_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'draft_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        SELECT 'archived_start=' || ppg_game_start('${GAME.textDoctor}')::text;
        SELECT 'missing_start=' || ppg_game_start('chapter-99-not-a-game')::text;
        SELECT 'bad_key=' || ppg_game_start('Bad Key')::text;
      ROLLBACK;`,
    )
    expect(jsonProbe(unpublished, 'draft_start')).toEqual({
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(jsonProbe(unpublished, 'draft_submit')).toEqual({
      ok: false,
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(jsonProbe(unpublished, 'archived_start')).toEqual({
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(jsonProbe(unpublished, 'missing_start')).toEqual({
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(jsonProbe(unpublished, 'bad_key')).toEqual({
      status: 'invalid_input',
      detail: 'invalid_game_key',
    })
  },
)

test(
  'Catalog availability helper applies caller role/gate: gated learner and staff true; ungated, revoked, unprovisioned, and unavailable targets false; RLS agrees',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        SELECT 'gated=' || ppg_game_catalog_available('${GAME.chartMatch}')::text;
        SELECT 'gated_catalog=' || coalesce((SELECT string_agg(game_key, ',' ORDER BY game_key) FROM ppg_game_catalog()), '');
        SELECT 'gated_visible=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        ${asRole('teacher', ids.teacher)}
        SELECT 'teacher=' || ppg_game_catalog_available('${GAME.chartMatch}')::text;
        SELECT 'teacher_catalog=' || count(*) FROM ppg_game_catalog();
        SELECT 'teacher_visible=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        ${asRole('admin', ids.admin)}
        SELECT 'admin=' || ppg_game_catalog_available('${GAME.chartMatch}')::text;
        SELECT 'admin_catalog=' || count(*) FROM ppg_game_catalog();
        SELECT 'admin_visible=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        UPDATE public.ppg_profiles SET consent = false WHERE id = '${ids.learner2}';
        ${asRole('learner', ids.learner2)}
        SELECT 'no_consent=' || ppg_game_catalog_available('${GAME.chartMatch}')::text;
        SELECT 'no_consent_catalog=' || count(*) FROM ppg_game_catalog();
        SELECT 'no_consent_visible=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        UPDATE public.ppg_profiles SET consent = true, prettest_unlocked_override = false WHERE id = '${ids.learner2}';
        DELETE FROM public.ppg_pretest_responses WHERE learner_id = '${ids.learner2}';
        ${asRole('learner', ids.learner2)}
        SELECT 'no_pretest=' || ppg_game_catalog_available('${GAME.chartMatch}')::text;
        SELECT 'no_pretest_catalog=' || count(*) FROM ppg_game_catalog();
        SELECT 'no_pretest_visible=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        ${gateOpen(ids.learner2)}
        UPDATE public.ppg_modules SET publication_state = 'draft' WHERE module_key = 'chapter-06';
        ${asRole('learner', ids.learner2)}
        SELECT 'draft_chapter=' || ppg_game_catalog_available('${GAME.chartMatch}')::text;
        SELECT 'draft_chapter_catalog=' || coalesce((SELECT string_agg(game_key, ',' ORDER BY game_key) FROM ppg_game_catalog()), '');
        SELECT 'available_other=' || ppg_game_catalog_available('${GAME.textDoctor}')::text;
        RESET ROLE;
        ${asRole('teacher', ids.teacher)}
        SELECT 'teacher_draft_chapter=' || ppg_game_catalog_available('${GAME.chartMatch}')::text;
        SELECT 'teacher_visible_after=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        UPDATE public.ppg_profiles SET session_revoked_at = date_trunc('second', now())
          WHERE id = '${ids.learner2}';
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"learner","sub":"${ids.learner2}","iat":1}';
        SELECT 'revoked=' || ppg_game_catalog_available('${GAME.textDoctor}')::text;
        SELECT 'revoked_catalog=' || count(*) FROM ppg_game_catalog();
        SELECT 'revoked_visible=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"learner","sub":"99999999-9999-9999-9999-999999999999","iat":1}';
        SELECT 'unprovisioned=' || ppg_game_catalog_available('${GAME.textDoctor}')::text;
        SELECT 'unprovisioned_visible=' || count(*) FROM public.ppg_games;
      ROLLBACK;`,
    )
    expect(lineValue(out, 'gated')).toBe('true')
    expect(lineValue(out, 'gated_catalog')).toBe(ALL_GAME_KEYS)
    expect(lineValue(out, 'gated_visible')).toBe('9')
    expect(lineValue(out, 'teacher')).toBe('true')
    expect(lineValue(out, 'teacher_catalog')).toBe('9')
    expect(lineValue(out, 'teacher_visible')).toBe('9')
    expect(lineValue(out, 'admin')).toBe('true')
    expect(lineValue(out, 'admin_catalog')).toBe('9')
    expect(lineValue(out, 'admin_visible')).toBe('9')
    expect(lineValue(out, 'no_consent')).toBe('false')
    expect(lineValue(out, 'no_consent_catalog')).toBe('0')
    expect(lineValue(out, 'no_consent_visible')).toBe('0')
    expect(lineValue(out, 'no_pretest')).toBe('false')
    expect(lineValue(out, 'no_pretest_catalog')).toBe('0')
    expect(lineValue(out, 'no_pretest_visible')).toBe('0')
    expect(lineValue(out, 'draft_chapter')).toBe('false')
    expect(lineValue(out, 'draft_chapter_catalog')).toBe(
      ALL_GAME_KEYS.replace(',chapter-06-chart-match', ''),
    )
    expect(lineValue(out, 'available_other')).toBe('true')
    expect(lineValue(out, 'teacher_draft_chapter')).toBe('false')
    expect(lineValue(out, 'teacher_visible_after')).toBe('8')
    expect(lineValue(out, 'revoked')).toBe('false')
    expect(lineValue(out, 'revoked_catalog')).toBe('0')
    expect(lineValue(out, 'revoked_visible')).toBe('0')
    expect(lineValue(out, 'unprovisioned')).toBe('false')
    expect(lineValue(out, 'unprovisioned_visible')).toBe('0')
  },
)

test(
  'Catalog RPC stats: per-caller best/attempts/cleared after attempts and clear, isolated per learner, neutral for staff',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner1)}
        ${gateOpen(ids.learner2)}
        DELETE FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner1}';
        INSERT INTO public.ppg_game_attempts
          (learner_id, game_key, mode, score, accuracy, correct_count, total_items, longest_streak, stars)
        VALUES
          ('${ids.learner1}', '${GAME.chartMatch}', 'practice', 1000, 1, 6, 6, 6, 3);
        INSERT INTO public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
        VALUES ('${ids.learner1}', 'game_clear', '${GAME.chartMatch}', 10)
        ON CONFLICT (learner_id, event_type, event_ref) DO NOTHING;
        ${asRole('learner', ids.learner1)}
        SELECT 'l1_chart=' || (SELECT to_jsonb(c)::text FROM ppg_game_catalog() c WHERE c.game_key = '${GAME.chartMatch}');
        RESET ROLE;
        ${asRole('learner', ids.learner2)}
        SELECT 'l2_before=' || (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.game_key) FROM ppg_game_catalog() c)::text;
        SELECT 'l2_ch06=' || (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.game_key) FROM ppg_game_catalog('chapter-06') c)::text;
        SELECT 'l2_order=' || (SELECT string_agg(game_key, ',' ORDER BY ordinality) FROM ppg_game_catalog() WITH ORDINALITY);
        ${submit('l2_wrong', GAME.chartMatch, { '1': 'type=column|elements=', '2': 'type=column|elements=', '3': 'type=column|elements=', '4': 'type=column|elements=', '5': 'type=column|elements=', '6': 'type=column|elements=' })}
        SELECT 'l2_after_wrong=' || (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.game_key) FROM ppg_game_catalog() c)::text;
        ${submit('l2_clear', GAME.chartMatch, { '1': CORRECT.chartMatch['1'], '2': CORRECT.chartMatch['2'], '3': CORRECT.chartMatch['3'], '4': 'type=column|elements=', '5': 'type=column|elements=', '6': 'type=column|elements=' })}
        SELECT 'l2_after_clear=' || (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.game_key) FROM ppg_game_catalog() c)::text;
        ${submit('l2_five', GAME.chartMatch, { '1': 'type=column|elements=', '2': CORRECT.chartMatch['2'], '3': CORRECT.chartMatch['3'], '4': CORRECT.chartMatch['4'], '5': CORRECT.chartMatch['5'], '6': CORRECT.chartMatch['6'] })}
        SELECT 'l2_after_five=' || (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.game_key) FROM ppg_game_catalog() c)::text;
        ${submit('l2_replay_wrong', GAME.chartMatch, { '1': 'type=column|elements=', '2': 'type=column|elements=', '3': 'type=column|elements=', '4': 'type=column|elements=', '5': 'type=column|elements=', '6': 'type=column|elements=' })}
        SELECT 'l2_after_replay=' || (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.game_key) FROM ppg_game_catalog() c)::text;
        RESET ROLE;
        ${asRole('teacher', ids.teacher)}
        SELECT 'teacher_chart=' || (SELECT to_jsonb(c)::text FROM ppg_game_catalog() c WHERE c.game_key = '${GAME.chartMatch}');
        RESET ROLE;
        ${asRole('admin', ids.admin)}
        SELECT 'admin_chart=' || (SELECT to_jsonb(c)::text FROM ppg_game_catalog() c WHERE c.game_key = '${GAME.chartMatch}');
        RESET ROLE;
      ROLLBACK;`,
    )

    const byKey = (rows: Array<Record<string, unknown>>) =>
      Object.fromEntries(rows.map((entry) => [entry.game_key, entry]))
    const statsOf = (entry: Record<string, unknown>) => ({
      best: entry.best,
      attempts: entry.attempts,
      cleared: entry.cleared,
    })
    const catalogKeys = [
      'attempts',
      'best',
      'chapter_key',
      'cleared',
      'description_th',
      'game_key',
      'template',
      'title_th',
    ]

    const l1Chart = jsonProbe(out, 'l1_chart')
    expect(Object.keys(l1Chart).sort()).toEqual(catalogKeys)
    expect(statsOf(l1Chart)).toEqual({
      best: { score: 1000, stars: 3 },
      attempts: 1,
      cleared: true,
    })

    const l2Before = byKey(jsonProbe(out, 'l2_before'))
    expect(Object.keys(l2Before).sort()).toEqual(ALL_GAME_KEYS.split(','))
    for (const key of Object.keys(l2Before)) {
      expect(Object.keys(l2Before[key]).sort(), key).toEqual(catalogKeys)
      expect(l2Before[key]).toMatchObject({
        game_key: key,
        best: { score: 0, stars: 0 },
        attempts: 0,
        cleared: false,
      })
    }
    const l2Chapter = jsonProbe(out, 'l2_ch06')
    expect(l2Chapter).toHaveLength(1)
    expect(statsOf(l2Chapter[0])).toEqual({
      best: { score: 0, stars: 0 },
      attempts: 0,
      cleared: false,
    })
    expect(lineValue(out, 'l2_order')).toBe(ORDERED_GAME_KEYS)

    expect(jsonProbe(out, 'l2_wrong')).toMatchObject({
      ok: true,
      score: 200,
      stars: 1,
      passed: false,
    })
    const afterWrong = byKey(jsonProbe(out, 'l2_after_wrong'))
    expect(statsOf(afterWrong[GAME.chartMatch])).toEqual({
      best: { score: 200, stars: 1 },
      attempts: 1,
      cleared: false,
    })
    expect(statsOf(afterWrong[GAME.textDoctor])).toEqual({
      best: { score: 0, stars: 0 },
      attempts: 0,
      cleared: false,
    })
    expect(statsOf(afterWrong[GAME.timingDirector])).toEqual({
      best: { score: 0, stars: 0 },
      attempts: 0,
      cleared: false,
    })

    const cleared = jsonProbe(out, 'l2_clear')
    expect(cleared).toMatchObject({ ok: true, score: 600, stars: 1, passed: true })
    expect(cleared.reward).toMatchObject({ xp_awarded: 10, reason: 'first_clear' })
    const afterClear = byKey(jsonProbe(out, 'l2_after_clear'))
    expect(statsOf(afterClear[GAME.chartMatch])).toEqual({
      best: { score: 600, stars: 1 },
      attempts: 2,
      cleared: true,
    })

    expect(jsonProbe(out, 'l2_five')).toMatchObject({
      ok: true,
      score: 867,
      stars: 2,
      passed: true,
    })
    const afterFive = byKey(jsonProbe(out, 'l2_after_five'))
    expect(statsOf(afterFive[GAME.chartMatch])).toEqual({
      best: { score: 867, stars: 2 },
      attempts: 3,
      cleared: true,
    })

    expect(jsonProbe(out, 'l2_replay_wrong')).toMatchObject({
      ok: true,
      score: 200,
      stars: 1,
      passed: false,
    })
    const afterReplay = byKey(jsonProbe(out, 'l2_after_replay'))
    expect(statsOf(afterReplay[GAME.chartMatch])).toEqual({
      best: { score: 867, stars: 2 },
      attempts: 4,
      cleared: true,
    })

    for (const label of ['teacher_chart', 'admin_chart']) {
      const row = jsonProbe(out, label)
      expect(Object.keys(row).sort(), label).toEqual(catalogKeys)
      expect(statsOf(row), label).toEqual({
        best: { score: 0, stars: 0 },
        attempts: 0,
        cleared: false,
      })
    }
  },
)

test(
  'Catalog cleared badge is pass-based: a daily-cap pass with no ledger row is still cleared, while XP stays ledger/cap gated',
  { skip: !hasLocalStack },
  () => {
    const wrongChart = {
      '4': 'type=column|elements=',
      '5': 'type=column|elements=',
      '6': 'type=column|elements=',
    }
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_xp_ledger (learner_id, event_type, event_ref, amount, created_at) VALUES
          ('${ids.learner2}', 'game_clear', 'cap-fill-1', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'cap-fill-2', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'cap-fill-3', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'cap-fill-4', 10, ${nowBangkokNoon}),
          ('${ids.learner2}', 'game_clear', 'cap-fill-5', 10, ${nowBangkokNoon});
        ${asRole('learner', ids.learner2)}
        SELECT 'start_daily=' || (ppg_game_start('${GAME.chartMatch}') -> 'reward' ->> 'daily_xp');
        ${submit('cap_pass', GAME.chartMatch, {
          '1': CORRECT.chartMatch['1'],
          '2': CORRECT.chartMatch['2'],
          '3': CORRECT.chartMatch['3'],
          ...wrongChart,
        })}
        SELECT 'chart=' || (SELECT to_jsonb(c)::text FROM ppg_game_catalog() c WHERE c.game_key = '${GAME.chartMatch}');
        RESET ROLE;
        SELECT 'chart_ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear'
            AND event_ref = '${GAME.chartMatch}';
        SELECT 'ledger_total=' || count(*) || ':' || coalesce(sum(amount), 0) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}' AND game_key = '${GAME.chartMatch}';
      ROLLBACK;`,
    )
    expect(lineValue(out, 'start_daily')).toBe('50')
    const capPass = jsonProbe(out, 'cap_pass')
    expect(capPass).toMatchObject({
      ok: true,
      score: 600,
      stars: 1,
      passed: true,
    })
    expect(capPass.reward).toEqual({
      xp_awarded: 0,
      daily_xp: 50,
      daily_cap: 50,
      reason: 'daily_cap',
    })
    const chart = jsonProbe(out, 'chart')
    expect({
      best: chart.best,
      attempts: chart.attempts,
      cleared: chart.cleared,
    }).toEqual({
      best: { score: 600, stars: 1 },
      attempts: 1,
      cleared: true,
    })
    expect(lineValue(out, 'chart_ledger')).toBe('0')
    expect(lineValue(out, 'ledger_total')).toBe('5:50')
    expect(lineValue(out, 'attempts')).toBe('1')
  },
)

test(
  'Direct client writes are denied; RLS scopes published games and own/staff attempts; revoked session reads nothing',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_game_attempts
          (learner_id, game_key, mode, score, accuracy, correct_count, total_items, longest_streak, stars)
        VALUES
          ('${ids.learner1}', '${GAME.chartMatch}', 'practice', 600, 0.5, 3, 6, 3, 1);
        ${asRole('learner', ids.learner2)}
        ${submit('own_attempt', GAME.chartMatch, CORRECT.chartMatch)}
        RESET ROLE;
        UPDATE public.ppg_games SET publication_state = 'draft' WHERE game_key = '${GAME.chartMatch}';
        ${asRole('learner', ids.learner2)}
        SELECT 'games_visible=' || string_agg(game_key, ',' ORDER BY game_key) FROM public.ppg_games;
        SAVEPOINT attempt_insert;
        INSERT INTO public.ppg_game_attempts (learner_id, game_key, score, accuracy, correct_count, total_items, longest_streak, stars)
        VALUES ('${ids.learner2}', '${GAME.chartMatch}', 1000, 1, 6, 6, 6, 3);
        ROLLBACK TO SAVEPOINT attempt_insert;
        SAVEPOINT attempt_update;
        UPDATE public.ppg_game_attempts SET score = 1000 WHERE learner_id = '${ids.learner2}';
        ROLLBACK TO SAVEPOINT attempt_update;
        SAVEPOINT attempt_delete;
        DELETE FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
        ROLLBACK TO SAVEPOINT attempt_delete;
        SAVEPOINT game_insert;
        INSERT INTO public.ppg_games (game_key, chapter_key, template, title_th, description_th)
        VALUES ('chapter-01-fake', 'chapter-01', 'chart_lab', 'x', 'y');
        ROLLBACK TO SAVEPOINT game_insert;
        SAVEPOINT game_update;
        UPDATE public.ppg_games SET title_th = 'hacked' WHERE game_key = '${GAME.chartMatch}';
        ROLLBACK TO SAVEPOINT game_update;
        SAVEPOINT ledger_forge;
        INSERT INTO public.ppg_xp_ledger (learner_id, event_type, event_ref, amount)
        VALUES ('${ids.learner2}', 'game_clear', '${GAME.chartMatch}', 999);
        ROLLBACK TO SAVEPOINT ledger_forge;
        SAVEPOINT item_select;
        SELECT count(*) FROM public.ppg_game_items;
        ROLLBACK TO SAVEPOINT item_select;
        SELECT 'own_attempts=' || count(*) || ':' || coalesce(string_agg(learner_id::text, ','), '')
          FROM public.ppg_game_attempts;
        RESET ROLE;
        ${asRole('teacher', ids.teacher)}
        SAVEPOINT teacher_item_select;
        SELECT count(*) FROM public.ppg_game_items;
        ROLLBACK TO SAVEPOINT teacher_item_select;
        SELECT 'teacher_attempts=' || count(*) FROM public.ppg_game_attempts;
        SELECT 'teacher_games=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        ${asRole('admin', ids.admin)}
        SELECT 'admin_attempts=' || count(*) FROM public.ppg_game_attempts;
        SELECT 'admin_games=' || count(*) FROM public.ppg_games;
        RESET ROLE;
        UPDATE public.ppg_profiles SET session_revoked_at = date_trunc('second', now())
          WHERE id = '${ids.learner2}';
        SET LOCAL role authenticated;
        SET LOCAL "request.jwt.claims" = '{"role":"learner","sub":"${ids.learner2}","iat":1}';
        SELECT 'revoked_games=' || count(*) FROM public.ppg_games;
        SELECT 'revoked_attempts=' || count(*) FROM public.ppg_game_attempts;
        RESET ROLE;
        SELECT 'rls=' || string_agg(c.relname || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname)
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname IN ('ppg_games', 'ppg_game_items', 'ppg_game_attempts');
        SELECT 'policies=' || string_agg(tablename || ':' || policyname, ',' ORDER BY tablename, policyname)
          FROM pg_policies
          WHERE schemaname = 'public' AND tablename IN ('ppg_games', 'ppg_game_items', 'ppg_game_attempts');
        SELECT 'items_priv=' || count(*) FROM information_schema.role_table_grants
          WHERE table_schema = 'public' AND table_name = 'ppg_game_items' AND grantee IN ('anon', 'authenticated');
        SELECT 'games_write_priv=' || count(*) FROM information_schema.role_table_grants
          WHERE table_schema = 'public' AND table_name = 'ppg_games'
            AND grantee IN ('anon', 'authenticated')
            AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
        SELECT 'attempts_write_priv=' || count(*) FROM information_schema.role_table_grants
          WHERE table_schema = 'public' AND table_name = 'ppg_game_attempts'
            AND grantee IN ('anon', 'authenticated')
            AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
        SELECT 'attempt_rows=' || count(*) FROM public.ppg_game_attempts;
        SELECT 'ledger_rows=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    // Eight published games remain visible after chapter-06 was drafted.
    expect(lineValue(out, 'games_visible')).toBe(
      ALL_GAME_KEYS.replace(',chapter-06-chart-match', ''),
    )
    expect(lineValue(out, 'own_attempts')).toContain(ids.learner2)
    expect(lineValue(out, 'own_attempts')).not.toContain(ids.learner1)
    expect(lineValue(out, 'teacher_attempts')).toBe('2')
    expect(lineValue(out, 'teacher_games')).toBe('8')
    expect(lineValue(out, 'admin_attempts')).toBe('2')
    expect(lineValue(out, 'admin_games')).toBe('8')
    expect(lineValue(out, 'revoked_games')).toBe('0')
    expect(lineValue(out, 'revoked_attempts')).toBe('0')
    expect(lineValue(out, 'rls')).toBe(
      'ppg_game_attempts:true,ppg_game_items:true,ppg_games:true',
    )
    expect(lineValue(out, 'policies')).toBe(
      'ppg_game_attempts:ppg_game_attempts_select,ppg_games:ppg_games_select',
    )
    expect(lineValue(out, 'items_priv')).toBe('0')
    expect(lineValue(out, 'games_write_priv')).toBe('0')
    expect(lineValue(out, 'attempts_write_priv')).toBe('0')
    // attempt rows: 1 seeded for learner1 + 1 inserted by the valid own submit
    expect(lineValue(out, 'attempt_rows')).toBe('2')
    expect(lineValue(out, 'ledger_rows')).toBe('1')
    expect(out).toContain('permission denied for table ppg_game_items')
    expect(out).toContain('permission denied for table ppg_game_attempts')
    expect(out).toContain('permission denied for table ppg_games')
    expect(out).toContain('row-level security policy')
  },
)

test(
  'Chapter and course publication gating: draft/archived chapter and inactive course hide the catalog and deny start/submit; unpublished games stay not_found',
  { skip: !hasLocalStack },
  () => {
    const draftChapter = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        UPDATE public.ppg_modules SET publication_state = 'draft' WHERE module_key = 'chapter-06';
        UPDATE public.ppg_modules SET publication_state = 'archived' WHERE module_key = 'chapter-08';
        ${asRole('learner', ids.learner2)}
        SELECT 'chart_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'chart_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        SELECT 'timing_start=' || ppg_game_start('${GAME.timingDirector}')::text;
        SELECT 'timing_submit=' || ppg_game_submit('${GAME.timingDirector}', ${answersLit(CORRECT.timingDirector)})::text;
        SELECT 'td_start=' || ppg_game_start('${GAME.textDoctor}')::text;
        SELECT 'visible=' || coalesce(string_agg(game_key, ',' ORDER BY game_key), '') FROM public.ppg_games;
        SELECT 'catalog=' || coalesce((SELECT string_agg(game_key, ',' ORDER BY game_key) FROM ppg_game_catalog()), '');
        SELECT 'catalog_ch04=' || coalesce((SELECT string_agg(game_key, ',' ORDER BY game_key) FROM ppg_game_catalog('chapter-04')), '');
        SELECT 'catalog_ch06=' || coalesce((SELECT string_agg(game_key, ',' ORDER BY game_key) FROM ppg_game_catalog('chapter-06')), '');
      ROLLBACK;`,
    )
    for (const label of ['chart_start', 'timing_start']) {
      expect(jsonProbe(draftChapter, label), label).toEqual({
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    for (const label of ['chart_submit', 'timing_submit']) {
      expect(jsonProbe(draftChapter, label), label).toEqual({
        ok: false,
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    expect(jsonProbe(draftChapter, 'td_start')).toMatchObject({ status: 'ok' })
    expect(lineValue(draftChapter, 'visible')).toBe(
      ALL_GAME_KEYS.replace(',chapter-06-chart-match', '').replace(
        ',chapter-08-timing-director',
        '',
      ),
    )
    expect(lineValue(draftChapter, 'catalog')).toBe(
      ALL_GAME_KEYS.replace(',chapter-06-chart-match', '').replace(
        ',chapter-08-timing-director',
        '',
      ),
    )
    expect(lineValue(draftChapter, 'catalog_ch04')).toBe(GAME.textDoctor)
    expect(lineValue(draftChapter, 'catalog_ch06')).toBe('')

    const inactiveCourse = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        UPDATE public.ppg_courses SET is_active = false WHERE course_key = (
          SELECT course_key FROM public.ppg_modules WHERE module_key = 'chapter-06'
        );
        ${asRole('learner', ids.learner2)}
        SELECT 'chart_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'chart_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        SELECT 'td_start=' || ppg_game_start('${GAME.textDoctor}')::text;
        SELECT 'visible_count=' || count(*) FROM public.ppg_games;
        SELECT 'catalog_count=' || count(*) FROM ppg_game_catalog();
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
      ROLLBACK;`,
    )
    expect(jsonProbe(inactiveCourse, 'chart_start')).toEqual({
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(jsonProbe(inactiveCourse, 'chart_submit')).toEqual({
      ok: false,
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(jsonProbe(inactiveCourse, 'td_start')).toEqual({
      status: 'not_found',
      detail: 'game_not_found',
    })
    expect(lineValue(inactiveCourse, 'visible_count')).toBe('0')
    expect(lineValue(inactiveCourse, 'catalog_count')).toBe('0')
    expect(lineValue(inactiveCourse, 'attempts')).toBe('0')

    const unpublished = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        UPDATE public.ppg_games SET publication_state = 'draft' WHERE game_key = '${GAME.chartMatch}';
        UPDATE public.ppg_games SET publication_state = 'archived' WHERE game_key = '${GAME.textDoctor}';
        ${asRole('learner', ids.learner2)}
        SELECT 'draft_start=' || ppg_game_start('${GAME.chartMatch}')::text;
        SELECT 'draft_submit=' || ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)})::text;
        SELECT 'archived_start=' || ppg_game_start('${GAME.textDoctor}')::text;
        SELECT 'archived_submit=' || ppg_game_submit('${GAME.textDoctor}', ${answersLit(CORRECT.textDoctor)})::text;
        SELECT 'catalog=' || coalesce((SELECT string_agg(game_key, ',' ORDER BY game_key) FROM ppg_game_catalog()), '');
      ROLLBACK;`,
    )
    for (const label of ['draft_start', 'archived_start']) {
      expect(jsonProbe(unpublished, label), label).toEqual({
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    for (const label of ['draft_submit', 'archived_submit']) {
      expect(jsonProbe(unpublished, label), label).toEqual({
        ok: false,
        status: 'not_found',
        detail: 'game_not_found',
      })
    }
    expect(lineValue(unpublished, 'catalog')).toBe(
      ALL_GAME_KEYS.replace(',chapter-04-text-doctor', '').replace(
        ',chapter-06-chart-match',
        '',
      ),
    )
  },
)

test(
  'Execute privileges: anon cannot execute arcade RPCs or read tables; authenticated cannot execute ppg_game_daily_xp; service_role lacks execute on learner-gated arcade RPCs',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        SELECT 'anon_start=' || has_function_privilege('anon', 'public.ppg_game_start(text)', 'execute')::text;
        SELECT 'anon_submit=' || has_function_privilege('anon', 'public.ppg_game_submit(text,jsonb,text,integer)', 'execute')::text;
        SELECT 'anon_check=' || has_function_privilege('anon', 'public.ppg_game_check_item(text,integer,text)', 'execute')::text;
        SELECT 'anon_catalog=' || has_function_privilege('anon', 'public.ppg_game_catalog(text)', 'execute')::text;
        SELECT 'anon_daily=' || has_function_privilege('anon', 'public.ppg_game_daily_xp(uuid)', 'execute')::text;
        SELECT 'anon_available=' || has_function_privilege('anon', 'public.ppg_game_catalog_available(text)', 'execute')::text;
        SELECT 'auth_start=' || has_function_privilege('authenticated', 'public.ppg_game_start(text)', 'execute')::text;
        SELECT 'auth_submit=' || has_function_privilege('authenticated', 'public.ppg_game_submit(text,jsonb,text,integer)', 'execute')::text;
        SELECT 'auth_check=' || has_function_privilege('authenticated', 'public.ppg_game_check_item(text,integer,text)', 'execute')::text;
        SELECT 'auth_catalog=' || has_function_privilege('authenticated', 'public.ppg_game_catalog(text)', 'execute')::text;
        SELECT 'auth_daily=' || has_function_privilege('authenticated', 'public.ppg_game_daily_xp(uuid)', 'execute')::text;
        SELECT 'auth_available=' || has_function_privilege('authenticated', 'public.ppg_game_catalog_available(text)', 'execute')::text;
        SELECT 'svc_start=' || has_function_privilege('service_role', 'public.ppg_game_start(text)', 'execute')::text;
        SELECT 'svc_submit=' || has_function_privilege('service_role', 'public.ppg_game_submit(text,jsonb,text,integer)', 'execute')::text;
        SELECT 'svc_check=' || has_function_privilege('service_role', 'public.ppg_game_check_item(text,integer,text)', 'execute')::text;
        SELECT 'svc_catalog=' || has_function_privilege('service_role', 'public.ppg_game_catalog(text)', 'execute')::text;
        SELECT 'svc_available=' || has_function_privilege('service_role', 'public.ppg_game_catalog_available(text)', 'execute')::text;
        SELECT 'svc_daily=' || has_function_privilege('service_role', 'public.ppg_game_daily_xp(uuid)', 'execute')::text;
        ${asRole('learner', ids.learner2)}
        SAVEPOINT daily;
        SELECT ppg_game_daily_xp('${ids.learner2}');
        ROLLBACK TO SAVEPOINT daily;
        RESET ROLE;
        SET LOCAL role anon;
        SET LOCAL "request.jwt.claims" = '{"role":"anon"}';
        SAVEPOINT anon_start;
        SELECT ppg_game_start('${GAME.chartMatch}');
        ROLLBACK TO SAVEPOINT anon_start;
        SAVEPOINT anon_submit;
        SELECT ppg_game_submit('${GAME.chartMatch}', ${answersLit(CORRECT.chartMatch)});
        ROLLBACK TO SAVEPOINT anon_submit;
        SAVEPOINT anon_check;
        SELECT ppg_game_check_item('${GAME.chartMatch}', 1, 'type=column|elements=');
        ROLLBACK TO SAVEPOINT anon_check;
        SAVEPOINT anon_catalog;
        SELECT * FROM ppg_game_catalog();
        ROLLBACK TO SAVEPOINT anon_catalog;
        SAVEPOINT anon_games;
        SELECT count(*) FROM public.ppg_games;
        ROLLBACK TO SAVEPOINT anon_games;
        SAVEPOINT anon_attempts;
        SELECT count(*) FROM public.ppg_game_attempts;
        ROLLBACK TO SAVEPOINT anon_attempts;
      ROLLBACK;`,
    )
    expect(lineValue(out, 'anon_start')).toBe('false')
    expect(lineValue(out, 'anon_submit')).toBe('false')
    expect(lineValue(out, 'anon_check')).toBe('false')
    expect(lineValue(out, 'anon_catalog')).toBe('false')
    expect(lineValue(out, 'anon_daily')).toBe('false')
    expect(lineValue(out, 'anon_available')).toBe('false')
    expect(lineValue(out, 'auth_start')).toBe('true')
    expect(lineValue(out, 'auth_submit')).toBe('true')
    expect(lineValue(out, 'auth_check')).toBe('true')
    expect(lineValue(out, 'auth_catalog')).toBe('true')
    expect(lineValue(out, 'auth_daily')).toBe('false')
    expect(lineValue(out, 'auth_available')).toBe('true')
    // service_role cannot satisfy the caller-role/gate predicate, so the
    // misleading execute grant was dropped from the arcade RPCs. The internal
    // ledger helper stays service_role-only.
    expect(lineValue(out, 'svc_start')).toBe('false')
    expect(lineValue(out, 'svc_submit')).toBe('false')
    expect(lineValue(out, 'svc_check')).toBe('false')
    expect(lineValue(out, 'svc_catalog')).toBe('false')
    expect(lineValue(out, 'svc_available')).toBe('false')
    expect(lineValue(out, 'svc_daily')).toBe('true')
    expect(out).toContain('permission denied for function ppg_game_daily_xp')
    expect(out).toContain('permission denied for function ppg_game_start')
    expect(out).toContain('permission denied for function ppg_game_submit')
    expect(out).toContain('permission denied for function ppg_game_check_item')
    expect(out).toContain('permission denied for function ppg_game_catalog')
    expect(out).toContain('permission denied for table ppg_games')
    expect(out).toContain('permission denied for table ppg_game_attempts')
  },
)

test(
  'Rate limit: 30 accepted submissions per learner per rolling 60s; old attempts do not count; 29-recent allowed / 30-recent blocked; counts across games',
  { skip: !hasLocalStack },
  () => {
    // 30 attempts older than 60s + 28 recent across two games: total >= 30,
    // but only the 29 recent (<60s) count, so the submission is accepted.
    const oldAndRecent = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_game_attempts
          (learner_id, game_key, mode, score, accuracy, correct_count, total_items, longest_streak, stars, created_at)
        SELECT '${ids.learner2}', '${GAME.chartMatch}', 'practice', 600, 0.5, 3, 6, 3, 1,
               now() - interval '2 minutes'
          FROM generate_series(1, 30);
        INSERT INTO public.ppg_game_attempts
          (learner_id, game_key, mode, score, accuracy, correct_count, total_items, longest_streak, stars, created_at)
        SELECT '${ids.learner2}',
               CASE WHEN i <= 14 THEN '${GAME.textDoctor}' ELSE '${GAME.chartMatch}' END,
               'practice', 600, 0.5, 3, 6, 3, 1, now() - interval '10 seconds'
          FROM generate_series(1, 28) i;
        ${asRole('learner', ids.learner2)}
        ${submit('allowed_old', GAME.chartMatch, CORRECT.chartMatch)}
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
        SELECT 'recent=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}' AND created_at > now() - interval '60 seconds';
      ROLLBACK;`,
    )
    expect(jsonProbe(oldAndRecent, 'allowed_old')).toMatchObject({
      ok: true,
      score: 1000,
      passed: true,
      reward: { xp_awarded: 10, reason: 'first_clear' },
    })
    expect(lineValue(oldAndRecent, 'attempts')).toBe('59')
    expect(lineValue(oldAndRecent, 'recent')).toBe('29')

    // 29 recent attempts across other games still allow the 30th: the throttle
    // counts every game for the learner, and the boundary is >= 30.
    const at29 = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_game_attempts
          (learner_id, game_key, mode, score, accuracy, correct_count, total_items, longest_streak, stars, created_at)
        SELECT '${ids.learner2}',
               CASE WHEN i <= 15 THEN '${GAME.textDoctor}' ELSE '${GAME.chartMatch}' END,
               'practice', 600, 0.5, 3, 6, 3, 1, now() - interval '10 seconds'
          FROM generate_series(1, 29) i;
        ${asRole('learner', ids.learner2)}
        ${submit('allowed_29', GAME.timingDirector, CORRECT.timingDirector)}
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
        SELECT 'recent=' || count(*) FROM public.ppg_game_attempts
          WHERE learner_id = '${ids.learner2}' AND created_at > now() - interval '60 seconds';
      ROLLBACK;`,
    )
    expect(jsonProbe(at29, 'allowed_29')).toMatchObject({
      ok: true,
      score: 1000,
      passed: true,
      reward: { xp_awarded: 10, reason: 'first_clear' },
    })
    expect(lineValue(at29, 'attempts')).toBe('30')
    expect(lineValue(at29, 'recent')).toBe('30')

    // 30 recent attempts split across two other games block a submission on a
    // third game; start still works and no attempt/ledger row is written.
    const blocked = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        INSERT INTO public.ppg_game_attempts
          (learner_id, game_key, mode, score, accuracy, correct_count, total_items, longest_streak, stars, created_at)
        SELECT '${ids.learner2}',
               CASE WHEN i <= 15 THEN '${GAME.textDoctor}' ELSE '${GAME.chartMatch}' END,
               'practice', 600, 0.5, 3, 6, 3, 1, now() - interval '10 seconds'
          FROM generate_series(1, 30) i;
        ${asRole('learner', ids.learner2)}
        SELECT 'start=' || (ppg_game_start('${GAME.timingDirector}') ->> 'status');
        ${submit('blocked', GAME.timingDirector, CORRECT.timingDirector)}
        RESET ROLE;
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner2}';
        SELECT 'ledger=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner2}' AND event_type = 'game_clear';
      ROLLBACK;`,
    )
    expect(lineValue(blocked, 'start')).toBe('ok')
    expect(jsonProbe(blocked, 'blocked')).toEqual({
      ok: false,
      status: 'too_many_requests',
      detail: 'rate_limited',
    })
    expect(lineValue(blocked, 'attempts')).toBe('30')
    expect(lineValue(blocked, 'ledger')).toBe('0')
  },
)

test(
  'Concurrency: submit takes a learner-wide advisory lock, so a concurrent submit waits behind a learner-lock holder',
  { skip: !hasLocalStack, timeout: 30_000 },
  async () => {
    const keyExpr = advisoryLockKey(ids.learner2)
    // An interactive psql session holds the transaction open until we send
    // ROLLBACK; no fixed sleep, and readiness is observed through pg_locks.
    const holder = spawn(
      'docker',
      ['exec', '-i', 'supabase_db_ppga', 'psql', '-U', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1'],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    )
    let holderOut = ''
    let holderErr = ''
    holder.stdout.on('data', (chunk) => {
      holderOut += String(chunk)
    })
    holder.stderr.on('data', (chunk) => {
      holderErr += String(chunk)
    })
    const holderExit = new Promise<number | null>((resolve, reject) => {
      holder.on('error', reject)
      holder.on('close', (code) => resolve(code))
    })
    let released = false
    const releaseHolder = async () => {
      if (!released) {
        released = true
        holder.stdin.write('ROLLBACK;\n')
        holder.stdin.end()
      }
      return withTimeout(holderExit, 5000, 'lock holder')
    }
    let submitPromise: ReturnType<typeof psqlAsync> | null = null
    try {
      holder.stdin.write(
        `BEGIN;\nSELECT pg_advisory_xact_lock(${keyExpr});\nSELECT 'lock_ready';\n`,
      )
      const held = await waitFor(async () => (await advisoryLockCount(keyExpr, true)) > 0)
      expect(held).toBe(true)

      let submitSettled = false
      submitPromise = psqlAsync(`
        BEGIN;
          ${gateOpen(ids.learner2)}
          ${asRole('learner', ids.learner2)}
          ${submit('after_holder', GAME.chartMatch, CORRECT.chartMatch)}
        ROLLBACK;`).finally(() => {
        submitSettled = true
      })
      const waiting = await waitFor(async () => (await advisoryLockCount(keyExpr, false)) > 0)
      expect(waiting).toBe(true)
      expect(submitSettled).toBe(false)

      const holderCode = await releaseHolder()
      expect(holderCode, holderErr || holderOut).toBe(0)
      expect(holderOut).toContain('lock_ready')

      const submitResult = await submitPromise
      expect(submitResult.code, submitResult.err || submitResult.out).toBe(0)
      expect(jsonProbe(submitResult.out, 'after_holder')).toMatchObject({
        ok: true,
        score: 1000,
        passed: true,
      })
    } finally {
      await releaseHolder().catch(() => {
        holder.kill('SIGKILL')
        return null
      })
      if (submitPromise) await submitPromise.catch(() => null)
    }
  },
)

test(
  'Concurrency: two parallel first-clear submits insert two attempts, award one +10 first_clear and one replay',
  { skip: !hasLocalStack, timeout: 30_000 },
  async () => {
    const tempLearner = '64110099-0099-0099-0099-000900090009'
    const cleanup = () => {
      sql(`
        DELETE FROM public.ppg_xp_ledger WHERE learner_id = '${tempLearner}';
        DELETE FROM public.ppg_game_attempts WHERE learner_id = '${tempLearner}';
        DELETE FROM public.ppg_pretest_responses WHERE learner_id = '${tempLearner}';
        DELETE FROM public.ppg_profiles WHERE id = '${tempLearner}';
        DELETE FROM auth.users WHERE id = '${tempLearner}';`)
    }
    cleanup()
    try {
      const setup = sql(`
        INSERT INTO auth.users (
          id, instance_id, role, aud, email, email_confirmed_at,
          confirmation_token, recovery_token, email_change, email_change_token_new,
          raw_user_meta_data, encrypted_password, raw_app_meta_data, created_at, updated_at
        ) VALUES (
          '${tempLearner}', '00000000-0000-0000-0000-000000000000',
          'authenticated', 'authenticated', '64110099@ppga.local', now(),
          '', '', '', '',
          '{"student_id":"64110099","full_name":"Arcade Concurrency","role":"learner"}'::jsonb,
          '$2b$10$VzQdKrz3ofDl5qOtIPM2FOqVndGoxGW0w06ZZYkQPT/BDF/8rLbja',
          '{"provider":"email","providers":["email"]}'::jsonb, now(), now()
        );
        UPDATE public.ppg_profiles SET consent = true, prettest_unlocked_override = false,
          session_revoked_at = null WHERE id = '${tempLearner}';
        DELETE FROM public.ppg_pretest_responses WHERE learner_id = '${tempLearner}';
        INSERT INTO public.ppg_pretest_responses
          (learner_id, instrument_version, language, answers, submitted_at)
        VALUES ('${tempLearner}', '2026.09.1', 'th', '{"item_1":"A"}'::jsonb, now());
        SELECT 'profile_role=' || role FROM public.ppg_profiles WHERE id = '${tempLearner}';
        SELECT 'pretest=' || count(*) FROM public.ppg_pretest_responses
          WHERE learner_id = '${tempLearner}' AND submitted_at IS NOT NULL;
      `)
      expect(setup).toContain('profile_role=learner')
      expect(setup).toContain('pretest=1')

      const runSubmit = (label: string) =>
        psqlAsync(`
          BEGIN;
            ${asRole('learner', tempLearner)}
            ${submit(label, GAME.chartMatch, CORRECT.chartMatch)}
          COMMIT;`)
      const [first, second] = await Promise.all([runSubmit('s1'), runSubmit('s2')])
      expect(first.code, first.err || first.out).toBe(0)
      expect(second.code, second.err || second.out).toBe(0)

      const results = [jsonProbe(first.out, 's1'), jsonProbe(second.out, 's2')]
      for (const result of results) {
        expect(result).toMatchObject({ ok: true, score: 1000, passed: true })
      }
      const firstClears = results.filter((result) => result.reward?.reason === 'first_clear')
      const replays = results.filter((result) => result.reward?.reason === 'replay')
      expect(firstClears).toHaveLength(1)
      expect(replays).toHaveLength(1)
      expect(firstClears[0].reward).toEqual({
        xp_awarded: 10,
        daily_xp: 10,
        daily_cap: 50,
        reason: 'first_clear',
      })
      expect(replays[0].reward).toEqual({
        xp_awarded: 0,
        daily_xp: 10,
        daily_cap: 50,
        reason: 'replay',
      })

      const after = sql(`
        SELECT 'attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${tempLearner}';
        SELECT 'ledger_rows=' || count(*) FROM public.ppg_xp_ledger
          WHERE learner_id = '${tempLearner}' AND event_type = 'game_clear';
        SELECT 'ledger_sum=' || coalesce(sum(amount), 0) FROM public.ppg_xp_ledger
          WHERE learner_id = '${tempLearner}' AND event_type = 'game_clear';
        SELECT 'ledger_ref=' || coalesce(string_agg(event_ref, ','), '') FROM public.ppg_xp_ledger
          WHERE learner_id = '${tempLearner}' AND event_type = 'game_clear';
      `)
      expect(lineValue(after, 'attempts')).toBe('2')
      expect(lineValue(after, 'ledger_rows')).toBe('1')
      expect(lineValue(after, 'ledger_sum')).toBe('10')
      expect(lineValue(after, 'ledger_ref')).toBe(GAME.chartMatch)
    } finally {
      cleanup()
    }
  },
)

test(
  'XP summary and leaderboard include game_clear rewards',
  { skip: !hasLocalStack },
  () => {
    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${asRole('learner', ids.learner2)}
        SELECT 'xp_before=' || (ppg_xp_summary() ->> 'total_xp');
        SELECT 'lb_before=' || (ppg_xp_leaderboard() ->> 'own_total_xp');
        ${submit('clear', GAME.chartMatch, CORRECT.chartMatch)}
        SELECT 'xp_after=' || (ppg_xp_summary() ->> 'total_xp');
        SELECT 'lb_after=' || (ppg_xp_leaderboard() ->> 'own_total_xp');
      ROLLBACK;`,
    )
    expect(jsonProbe(out, 'clear').reward).toMatchObject({
      xp_awarded: 10,
      reason: 'first_clear',
    })
    const xpBefore = Number(lineValue(out, 'xp_before'))
    const xpAfter = Number(lineValue(out, 'xp_after'))
    const lbBefore = Number(lineValue(out, 'lb_before'))
    const lbAfter = Number(lineValue(out, 'lb_after'))
    expect(xpAfter - xpBefore).toBe(10)
    expect(lbBefore).toBe(xpBefore)
    expect(lbAfter).toBe(xpAfter)
  },
)

test(
  'Game activity leaves research table content and learner 64110001 local XP baseline unchanged; research export excludes ledger/game data',
  { skip: !hasLocalStack },
  () => {
    const researchTables = [
      'ppg_pretest_responses',
      'ppg_posttest_responses',
      'ppg_posttest_retry_attempts',
      'ppg_survey_responses',
      'ppg_chapter_test_attempts',
      'ppg_module_missions',
    ]
    const snapshotParts = [
      ...researchTables.map((table) => `(SELECT count(*) FROM public.${table})`),
      ...researchTables.map(
        (table) =>
          `coalesce((SELECT md5(coalesce(string_agg(row_to_json(r)::text, '|' ORDER BY row_to_json(r)::text), '')) FROM public.${table} r), '')`,
      ),
      `coalesce((SELECT sum(amount)::int FROM public.ppg_xp_ledger WHERE learner_id = '${ids.learner1}'), 0)`,
      `coalesce((SELECT sum(amount)::int FROM public.ppg_xp_ledger WHERE learner_id = '${ids.learner1}' AND event_type = 'game_clear'), 0)`,
    ]
    const snapshot = (label: string) =>
      `SELECT '${label}=' || concat_ws(':', ${snapshotParts.join(', ')});`

    const out = sql(`
      BEGIN;
        ${gateOpen(ids.learner2)}
        ${snapshot('before')}
        SELECT 'learner1_total_before=' || coalesce((SELECT sum(amount)::int FROM public.ppg_xp_ledger WHERE learner_id = '${ids.learner1}'), 0);
        ${asRole('learner', ids.learner2)}
        ${submit('game1', GAME.chartMatch, CORRECT.chartMatch)}
        ${submit('game2', GAME.textDoctor, CORRECT.textDoctor)}
        ${submit('game3', GAME.timingDirector, CORRECT.timingDirector)}
        RESET ROLE;
        ${snapshot('after')}
        SELECT 'learner1_total_after=' || coalesce((SELECT sum(amount)::int FROM public.ppg_xp_ledger WHERE learner_id = '${ids.learner1}'), 0);
        SELECT 'learner1_game_clear=' || coalesce((SELECT sum(amount)::int FROM public.ppg_xp_ledger
          WHERE learner_id = '${ids.learner1}' AND event_type = 'game_clear'), 0);
        SELECT 'learner1_attempts=' || count(*) FROM public.ppg_game_attempts WHERE learner_id = '${ids.learner1}';
        SELECT 'export_refs_game=' || (pg_get_functiondef('public.ppg_research_export(text)'::regprocedure) ~* 'ppg_game|ppg_xp_ledger')::text;
        ${asRole('teacher', ids.teacher)}
        SELECT 'export_text=' || (ppg_research_export('csv')::text NOT LIKE '%game_clear%')::text;
      ROLLBACK;`,
    )
    const before = lineValue(out, 'before')
    const after = lineValue(out, 'after')
    expect(before.length).toBeGreaterThan(0)
    // Counts + per-table row-content md5 hashes + learner1 XP total/game_clear
    // stay identical in both snapshots.
    expect(before.split(':')).toHaveLength(researchTables.length * 2 + 2)
    expect(after).toBe(before)
    // Learner 64110001 local seed baseline is 0 XP (the production invariant of
    // 2300 XP is documented separately and is not asserted locally unless this
    // database is seeded to match production). The arcade run must leave it
    // unchanged and give learner1 no attempts/game_clear XP.
    expect(lineValue(out, 'learner1_total_before')).toBe('0')
    expect(lineValue(out, 'learner1_total_after')).toBe('0')
    expect(lineValue(out, 'learner1_game_clear')).toBe('0')
    expect(before.split(':').slice(-2)).toEqual(['0', '0'])
    expect(after.split(':').slice(-2)).toEqual(['0', '0'])
    expect(lineValue(out, 'learner1_attempts')).toBe('0')
    expect(lineValue(out, 'export_refs_game')).toBe('false')
    expect(lineValue(out, 'export_text')).toBe('true')
  },
)
