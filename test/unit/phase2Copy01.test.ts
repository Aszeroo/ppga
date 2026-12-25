import { test, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

import {
  buildChallengeContext,
  buildChapterChallengeSteps,
  chapterChallengeTrackSteps,
  type ChallengeReadInput,
} from '../../lib/challengeStages'
import thMessages from '../../messages/th.json'

/**
 * COPY-01 static/unit guards (CI without a database): Thai-only copy has no
 * login typo, no ASCII ellipses, no retired Final Project wording, no raw
 * backend detail rendered on learner/teacher/admin pages, no internal slugs in
 * receipts, a CAI chapter flow track without the legacy Self-Check step,
 * aligned badge copy via an idempotent migration, and Thai per-page metadata.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('Thai copy: login typo fixed, ellipses normalised, retired wording removed', () => {
  const login = thMessages.login as Record<string, unknown>
  const wrong = '\u0e0a\u0e37\u0e48\u0e1c\u0e39\u0e49\u0e43\u0e0a\u0e49'
  const right = '\u0e0a\u0e37\u0e48\u0e2d\u0e1c\u0e39\u0e49\u0e43\u0e0a\u0e49'
  for (const key of ['identifierHint', 'identifierError', 'invalidCredentials']) {
    expect(String(login[key])).not.toContain(wrong)
    expect(String(login[key])).toContain(right)
  }
  const flatten = (value: unknown): string[] =>
    typeof value === 'string'
      ? [value]
      : value && typeof value === 'object'
        ? Object.values(value as Record<string, unknown>).flatMap(flatten)
        : []
  const all = flatten(thMessages).join('\n')
  expect(all).not.toContain('...')
  expect(all).not.toContain('Immutable')
  expect(all).not.toContain('Final Project')
  expect(thMessages.pretest.immutableTag).toBe(thMessages.posttest.immutableTag)
  expect(thMessages.pretest.immutableTag).not.toContain('Immutable')
  expect(thMessages.home.linkPostTest).not.toMatch(/Final Project/i)
  expect(thMessages.home.states.closeLocked).not.toMatch(/Final Project|Post-Test/i)
  expect(thMessages.home.linkReviewStatus).not.toMatch(/Final Project/i)
  // Survey/pre-test empty states are user-facing Thai, not raw diagnostics.
  const diagnostic = '\u0e44\u0e21\u0e48\u0e21\u0e35\u0e40\u0e04\u0e23\u0e37\u0e48\u0e2d\u0e07\u0e21\u0e37\u0e2d'
  expect(thMessages.pretest.states.itemsEmpty).not.toContain(diagnostic)
  expect(thMessages.survey.states.itemsEmpty).not.toContain(diagnostic)
  expect(thMessages.pretest.states.itemsEmpty).not.toMatch(/[A-Za-z]{3,}/)
  expect(thMessages.survey.states.itemsEmpty).not.toMatch(/[A-Za-z]{3,}/)
})

test('auth pages render Thai errors, never raw Zod / HTTP / network diagnostics', () => {
  for (const file of [
    'app/[locale]/login/page.tsx',
    'app/[locale]/change-password/page.tsx',
    'app/[locale]/logout/page.tsx',
  ]) {
    const src = read(file)
    expect(src, file).not.toContain('HTTP ${res.status}')
    expect(src, file).not.toContain("'network error'")
    expect(src, file).not.toContain('.detail ??')
    expect(src, file).not.toMatch(/issues\.map\(/)
  }
  const login = read('app/[locale]/login/page.tsx')
  expect(login).toContain("t('passwordError')")
  expect(login).toContain("t('networkError')")
  const change = read('app/[locale]/change-password/page.tsx')
  expect(change).toContain("t('currentPasswordError')")
  expect(change).toContain("t('newPasswordError')")
  expect(change).toContain("t('sessionExpired')")
  const logout = read('app/[locale]/logout/page.tsx')
  expect(logout).toContain("t('networkError')")
})

test('learner and teacher/admin surfaces do not render raw backend detail', () => {
  for (const file of [
    'app/[locale]/page.tsx',
    'app/[locale]/content/page.tsx',
    'app/[locale]/pre-test/page.tsx',
    'app/[locale]/post-test/page.tsx',
    'app/[locale]/survey/page.tsx',
    'app/[locale]/badges/page.tsx',
    'app/[locale]/leaderboard/page.tsx',
    'app/[locale]/course/[moduleKey]/practical/page.tsx',
    'app/[locale]/course/[moduleKey]/review/page.tsx',
    'app/[locale]/teacher/students/page.tsx',
    'app/[locale]/teacher/attendance/page.tsx',
  ]) {
    const src = read(file)
    expect(src, file).not.toMatch(/\{\s*(state|data|latest|history)\.detail\s*\}/)
    expect(src, file).not.toContain('detail={')
  }
})

test('receipts show Thai labels only; internal slugs/versions stay in data attributes', () => {
  const chapter = read('app/[locale]/course/[moduleKey]/chapter-test/[phase]/page.tsx')
  expect(chapter).not.toContain('\u00b7 ${chapterKey}')
  expect(chapter).not.toContain('({state.nextChapterKey})')
  expect(chapter).toContain('data-ppg-next-chapter={state.nextChapterKey}')
  expect(chapter).toContain('data-ppg-chapter-key={chapterKey}')

  const pretest = read('app/[locale]/pre-test/page.tsx')
  expect(pretest).not.toContain('{state.instrumentVersion} / {state.language}')
  expect(pretest).not.toContain('/ {state.score}')
  expect(pretest).toContain('data-ppg-instrument-version={state.instrumentVersion}')
  expect(pretest).toContain('data-ppg-language={state.language}')

  const survey = read('app/[locale]/survey/page.tsx')
  expect(survey).not.toContain('state.instrumentVersion} / {state.language}')
  expect(survey).toContain('data-ppg-instrument-version={state.instrumentVersion}')
  expect(survey).toContain('data-ppg-language={state.language}')
})

test('pre-test form hides unless the gate is ok, consented/overridden, and unsubmitted', () => {
  const src = read('app/[locale]/pre-test/page.tsx')
  expect(src).toContain('const gateReady')
  expect(src).toContain('Boolean(gate.consent || gate.override)')
  expect(src).toContain('hideForm={!gateReady}')
})

test('badge gallery icon map keeps only the current CAI keys', () => {
  const src = read('app/[locale]/badges/page.tsx')
  for (const legacy of [
    'first_steps',
    'mission_ready',
    'module_01_mission',
    'module_10_mission',
    'module_11_mission',
    'final_boss',
    'level_5',
    'course_complete',
  ]) {
    expect(src, legacy).not.toContain(`${legacy}:`)
  }
  for (const key of [
    'first_chapter_cleared',
    'perfect_chapter_posttest',
    'all_chapters_cleared',
    'final_test_complete',
  ]) {
    expect(src, key).toContain(`${key}:`)
  }
})

test('badge copy migration updates legacy copy without touching keys, events or awards', () => {
  const file = 'supabase/migrations/20261224000100_badge_copy_cai.sql'
  expect(existsSync(`${base}/${file}`)).toBe(true)
  const sql = read(file)
  const legacyKeys = [
    'first_steps',
    'mission_ready',
    ...Array.from({ length: 10 }, (_, i) => `module_${String(i + 1).padStart(2, '0')}_mission`),
    'final_boss',
    'level_5',
    'course_complete',
  ]
  for (const key of legacyKeys) {
    expect(sql, key).toContain(`where badge_key = '${key}'`)
  }
  expect(sql).not.toMatch(/insert\s+into/i)
  expect(sql).not.toMatch(/delete\s+from/i)
  expect(sql).not.toMatch(/drop\s+/i)
  expect(sql).not.toMatch(/award_event\s*=/)
  expect(sql).not.toContain('label_en')
  expect(sql).not.toMatch(/Final Project|Practical|Self-Check/)
  expect(sql).not.toContain('\u0e42\u0e21\u0e14\u0e39\u0e25') // module
  expect(sql).not.toContain('\u0e43\u0e1a\u0e07\u0e32\u0e19') // worksheet
  const statements = sql
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('--'))
  expect(statements.length).toBe(legacyKeys.length)
  for (const statement of statements) {
    expect(statement.startsWith('update public.ppg_badge_types set ')).toBe(true)
    expect(statement).toContain("where badge_key = '")
  }
})

test('CAI chapters use the Lesson -> Mission -> Result track; legacy modules keep 4 steps', () => {
  const fresh = buildChapterChallengeSteps({
    lessonsVisible: true,
    missionAvailable: true,
    completed: false,
    rewardEventExists: false,
  })
  expect(fresh.map((s) => s.key)).toEqual(['lesson', 'mission', 'result'])
  expect(fresh.map((s) => s.orderIndex)).toEqual([1, 2, 3])
  // The Lesson has no reading evidence in these reads: visible content stays
  // open (actionable), never falsely cleared just because the Mission opened.
  expect(fresh.map((s) => s.state)).toEqual(['open', 'open', 'open'])
  expect(fresh.find((s) => s.state === 'cleared')).toBeUndefined()

  const beforeMission = buildChapterChallengeSteps({
    lessonsVisible: true,
    missionAvailable: false,
    completed: false,
    rewardEventExists: false,
  })
  expect(beforeMission.map((s) => s.state)).toEqual(['open', 'locked', 'locked'])

  // Completion clears the Result even when the reward ledger row is missing
  // or its read degraded: a completed Mission IS pass evidence, and the
  // unlinked Result step must not sit as an open frontier with no action.
  const resultOpen = buildChapterChallengeSteps({
    lessonsVisible: true,
    missionAvailable: true,
    completed: true,
    rewardEventExists: false,
  })
  expect(resultOpen.map((s) => s.state)).toEqual(['open', 'cleared', 'cleared'])

  const cleared = buildChapterChallengeSteps({
    lessonsVisible: true,
    missionAvailable: true,
    completed: true,
    rewardEventExists: true,
  })
  expect(cleared.map((s) => s.state)).toEqual(['open', 'cleared', 'cleared'])

  const locked = buildChapterChallengeSteps({
    lessonsVisible: false,
    missionAvailable: false,
    completed: false,
    rewardEventExists: false,
  })
  expect(locked.map((s) => s.state)).toEqual(['locked', 'locked', 'locked'])

  const me = 'aaaaaaaa-0000-0000-0000-000000000001'
  const reads: ChallengeReadInput = {
    lessons: { status: 'ok', lessons: [{ lesson_key: 'chapter-01-lesson-01' }] },
    ledger: { status: 'ok', uid: me, rows: [] },
    completed: { status: 'ok', uid: me, rows: [] },
    kinds: { status: 'ok', keys: [] },
    availability: { status: 'ok' },
    map: { status: 'ok', modules: [{ module_key: 'chapter-01', order_index: 1, lock_state: 'open' }] },
  }
  const copy = {
    title: (key: string) => `title:${key}`,
    state: (state: string) => `state:${state}`,
    current: 'now',
  }
  const ctx = buildChallengeContext('chapter-01', reads)
  const track = chapterChallengeTrackSteps(ctx, 'chapter-01', copy)
  expect(track.map((s) => s.key)).toEqual(['lesson', 'mission', 'result'])
  expect(track.some((s) => s.title.includes('selfcheck'))).toBe(false)
  expect(track.map((s) => s.state)).toEqual(['open', 'open', 'open'])
  // The frontier is the open Lesson, which carries an actionable link.
  expect(track.find((s) => s.isCurrent)?.key).toBe('lesson')
  expect(track.find((s) => s.isCurrent)?.href).toBeDefined()
  expect(track[0].href).toEqual({
    pathname: '/course/[moduleKey]/[lessonKey]',
    params: { moduleKey: 'chapter-01', lessonKey: 'chapter-01-lesson-01' },
  })
  expect(track[1].href).toEqual({
    pathname: '/course/[moduleKey]/mission',
    params: { moduleKey: 'chapter-01' },
  })
  // The chapter Mission page is the Result destination too: never self-link.
  expect(track[2].href).toBeUndefined()

  const completedCtx = buildChallengeContext('chapter-01', {
    ...reads,
    completed: { status: 'ok', uid: me, rows: [{ module_key: 'chapter-01', learner_id: me }] },
  })
  const completedTrack = chapterChallengeTrackSteps(completedCtx, 'chapter-01', copy)
  expect(completedTrack.map((s) => s.state)).toEqual(['open', 'cleared', 'cleared'])
  // Even with the reward ledger row missing, the unlinked Result is cleared
  // (not the current open frontier); the current step has a real action link.
  expect(completedTrack.find((s) => s.isCurrent)?.key).toBe('lesson')
  expect(completedTrack.find((s) => s.isCurrent)?.href).toBeDefined()
  expect(completedTrack[2].state).toBe('cleared')
  expect(completedTrack[2].href).toBeUndefined()

  const allClearedCtx = buildChallengeContext('chapter-01', {
    ...reads,
    ledger: {
      status: 'ok',
      uid: me,
      rows: [{ learner_id: me, event_type: 'knowledge_mission_pass', event_ref: 'chapter-01', amount: 100 }],
    },
    completed: { status: 'ok', uid: me, rows: [{ module_key: 'chapter-01', learner_id: me }] },
  })
  const allCleared = chapterChallengeTrackSteps(allClearedCtx, 'chapter-01', copy)
  expect(allCleared.map((s) => s.state)).toEqual(['open', 'cleared', 'cleared'])
  expect(allCleared.find((s) => s.isCurrent)?.key).toBe('lesson')
  expect(allCleared.find((s) => s.isCurrent)?.href).toBeDefined()
  expect(allCleared.some((s) => s.isCurrent && s.key === 'result')).toBe(false)

  const missionPage = read('app/[locale]/course/[moduleKey]/mission/page.tsx')
  expect(missionPage).toContain('isChapterKey(moduleKey)')
  expect(missionPage).toContain('chapterChallengeTrackSteps')
})

test('Thai metadata: root layout metadata + noscript + per-page generateMetadata', () => {
  const meta = thMessages.metadata
  expect(meta.rootTitle).toContain('21910-2006')
  expect(meta.rootDescription).toContain('21910-2006')
  expect(meta.rootDescription).toContain('9 \u0e1a\u0e17')
  expect(meta.titleTemplate).toBe('%s | PPGA')
  expect(meta.noscript).toContain('JavaScript')
  for (const key of [
    'login',
    'logout',
    'changePassword',
    'home',
    'course',
    'chapter',
    'lesson',
    'chapterTestPre',
    'chapterTestPost',
    'mission',
    'practical',
    'review',
    'preTest',
    'postTest',
    'survey',
    'content',
    'badges',
    'leaderboard',
    'profile',
    'health',
    'gallery',
    'teacherProgress',
    'teacherStudents',
    'teacherAttendance',
    'adminUsers',
    'adminAudit',
    'adminProvisioning',
    'adminPublication',
    'adminExport',
    'teacherReview',
    'game',
    'arcade',
  ]) {
    const entry = (meta.pages as Record<string, { title: string; description: string }>)[key]
    expect(entry?.title.length, key).toBeGreaterThan(0)
    expect(entry?.description.length, key).toBeGreaterThan(0)
  }
  const layout = read('app/layout.tsx')
  expect(layout).toContain('<html lang="th"')
  expect(layout).toContain('messages.metadata.rootTitle')
  expect(layout).toContain('messages.metadata.rootDescription')
  expect(layout).toContain('messages.metadata.noscript')
  expect(layout).toContain('<noscript>')

  for (const file of [
    'app/[locale]/login/layout.tsx',
    'app/[locale]/logout/layout.tsx',
    'app/[locale]/change-password/layout.tsx',
    'app/[locale]/gallery/layout.tsx',
    'app/[locale]/page.tsx',
    'app/[locale]/course/page.tsx',
    'app/[locale]/course/[moduleKey]/page.tsx',
    'app/[locale]/course/[moduleKey]/[lessonKey]/page.tsx',
    'app/[locale]/course/[moduleKey]/mission/page.tsx',
    'app/[locale]/course/[moduleKey]/game/page.tsx',
    'app/[locale]/arcade/page.tsx',
    'app/[locale]/course/[moduleKey]/chapter-test/[phase]/page.tsx',
    'app/[locale]/pre-test/page.tsx',
    'app/[locale]/post-test/page.tsx',
    'app/[locale]/survey/page.tsx',
    'app/[locale]/badges/page.tsx',
    'app/[locale]/leaderboard/page.tsx',
    'app/[locale]/profile/page.tsx',
    'app/[locale]/health/page.tsx',
    'app/[locale]/teacher/students/page.tsx',
    'app/[locale]/teacher/attendance/page.tsx',
    'app/[locale]/teacher/progress/page.tsx',
    'app/[locale]/teacher/review/page.tsx',
    'app/[locale]/teacher/review/[submissionId]/page.tsx',
    'app/[locale]/admin/users/page.tsx',
    'app/[locale]/admin/audit/page.tsx',
    'app/[locale]/admin/export/page.tsx',
    'app/[locale]/admin/publication/page.tsx',
    'app/[locale]/admin/provisioning/page.tsx',
  ]) {
    expect(read(file), file).toContain('generateMetadata')
  }
})

test('metadata titles are distinct and validated per route', () => {
  const pages = thMessages.metadata.pages as Record<string, { title: string; description: string }>
  expect(pages.chapter.title).not.toBe(pages.lesson.title)
  expect(pages.chapter.title).toBe('\u0e20\u0e32\u0e1e\u0e23\u0e27\u0e21\u0e1a\u0e17')
  expect(pages.chapter.description).not.toBe(pages.lesson.description)
  expect(pages.preTest.title).not.toBe(pages.chapterTestPre.title)
  // Retired teacher review metadata must match the UnavailableSurface copy,
  // not describe an active review queue.
  expect(pages.teacherReview.title).toBe(thMessages.review.unavailableTitle)
  expect(pages.teacherReview.description).toBe(thMessages.review.unavailableBody)
  // No bilingual "in your language" phrasing remains in gallery/badges copy.
  const bilingual = '\u0e43\u0e19\u0e20\u0e32\u0e29\u0e32\u0e02\u0e2d\u0e07\u0e04\u0e38\u0e13'
  expect(pages.gallery.description).not.toContain(bilingual)
  expect(pages.badges.description).not.toContain(bilingual)
  expect(thMessages.gallery.intro).not.toContain(bilingual)
  expect(thMessages.badge.intro).not.toContain(bilingual)
  expect(thMessages.metadata.errorTitle.length).toBeGreaterThan(0)

  const chapterTest = read('app/[locale]/course/[moduleKey]/chapter-test/[phase]/page.tsx')
  const start = chapterTest.indexOf('export async function generateMetadata')
  const metaFn = chapterTest.slice(start, chapterTest.indexOf('export default', start))
  expect(metaFn).toContain('const { moduleKey, phase } = await params')
  expect(metaFn).toContain('isChapterKey(moduleKey)')
  expect(metaFn).toContain('isChapterTestPhase(phase)')
  expect(metaFn).toContain('notFound()')
  expect(metaFn.indexOf('notFound()')).toBeLessThan(metaFn.indexOf('pages.chapterTestPre.title'))
})

test('route params remount stateful components and the review route drops raw detail', () => {
  const modulePage = read('app/[locale]/course/[moduleKey]/page.tsx')
  expect(modulePage).toContain('key={chapterKey}')
  const lessonPage = read('app/[locale]/course/[moduleKey]/[lessonKey]/page.tsx')
  expect(lessonPage).toContain('key={lessonKey}')

  const reviewPage = read('app/[locale]/teacher/review/[submissionId]/page.tsx')
  expect(reviewPage).not.toContain('criteria.detail')
  expect(reviewPage).not.toMatch(/\.detail\b/)
  expect(reviewPage).toContain("t('queueUnauthorized')")
  expect(reviewPage).toContain("t('queueError')")
  expect(reviewPage).toContain("t('pages.teacherReview.title')")
  expect(reviewPage).toContain("t('pages.teacherReview.description')")
})
