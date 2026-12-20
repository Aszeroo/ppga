/**
 * PPGA LEARN-03 static/unit guard (no DB): the Final Test screen copy, form
 * visibility and receipt agree with the retry backend in every state, the
 * course map exposes state-aware links to the Final Test and Survey, and the
 * completed learner keeps stable secondary access from the dashboard.
 */
import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

import {
  deriveCourseCloseLinks,
  derivePosttestView,
  posttestItemsIssueKey,
  type FinalTestStateLike,
  type PosttestItemsStateLike,
  type PosttestStateLike,
} from '../../lib/finalTestView'

const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

interface ThMessages {
  posttest: { states: Record<string, string> } & Record<string, unknown>
  course: { finalTest: Record<string, unknown> }
  home: { loop: Record<string, unknown> }
  survey: { states: Record<string, string> } & Record<string, unknown>
}

const messages = JSON.parse(read('messages/th.json')) as ThMessages
const posttest = messages.posttest
const posttestStates = posttest.states
const courseFinalTest = messages.course.finalTest
const loop = messages.home.loop
const survey = messages.survey

const okState = (over: Partial<PosttestStateLike> = {}): PosttestStateLike => ({
  status: 'ok',
  unlocked: true,
  submitted: false,
  ...over,
})
const itemsOk = (count = 50): PosttestItemsStateLike => ({
  status: 'ok',
  items: Array.from({ length: count }, () => ({})),
})
const finalState = (over: Partial<FinalTestStateLike> = {}): FinalTestStateLike => ({
  completed: true,
  first_score: 40,
  best_score: 48,
  attempts: 2,
  ...over,
})

test('posttest view: locked shows no form and a locked mode', () => {
  const locked = derivePosttestView({
    state: okState({ unlocked: false }),
    finalState: null,
    itemsState: itemsOk(),
  })
  expect(locked.showForm).toBe(false)
  expect(locked.mode).toBe('locked')
  expect(locked.submitted).toBe(false)
  expect(locked.attemptNumber).toBeNull()
  expect(locked.firstScoreDisplay).toBe('-')
  expect(locked.bestScoreDisplay).toBe('-')

  const deniedItems = derivePosttestView({
    state: okState({ unlocked: false }),
    finalState: null,
    itemsState: { status: 'denied' },
  })
  expect(deniedItems.showForm).toBe(false)
  expect(deniedItems.mode).toBe('locked')
})

test('posttest view: unlocked without submission shows attempt 1 form', () => {
  const view = derivePosttestView({
    state: okState(),
    finalState: null,
    itemsState: itemsOk(),
  })
  expect(view.showForm).toBe(true)
  expect(view.mode).toBe('first')
  expect(view.attemptNumber).toBe(1)
  expect(view.submitted).toBe(false)
  expect(view.itemCount).toBe(50)
  expect(view.attempts).toBe(0)
})

test('posttest view: submitted keeps the receipt and labels the retry form with the next attempt', () => {
  const view = derivePosttestView({
    state: okState({ submitted: true, score: 40 }),
    finalState: finalState({ attempts: 2, first_score: 40, best_score: 48 }),
    itemsState: itemsOk(),
  })
  expect(view.submitted).toBe(true)
  expect(view.showForm).toBe(true)
  expect(view.mode).toBe('retry')
  expect(view.attemptNumber).toBe(3)
  expect(view.attempts).toBe(2)
  expect(view.firstScoreDisplay).toBe('40/50')
  expect(view.bestScoreDisplay).toBe('48/50')
})

test('posttest view: submitted with a failed aggregate read falls back to the stored first score', () => {
  const view = derivePosttestView({
    state: okState({ submitted: true, score: 37 }),
    finalState: null,
    itemsState: itemsOk(),
  })
  expect(view.mode).toBe('retry')
  expect(view.attemptNumber).toBe(2)
  expect(view.attempts).toBe(1)
  expect(view.firstScoreDisplay).toBe('37/50')
  expect(view.bestScoreDisplay).toBe('37/50')
})

test('posttest view: items unavailable hides the form while the receipt still renders', () => {
  const view = derivePosttestView({
    state: okState({ submitted: true, score: 40 }),
    finalState: finalState(),
    itemsState: { status: 'error' },
  })
  expect(view.showForm).toBe(false)
  expect(view.mode).toBe('unavailable')
  expect(view.submitted).toBe(true)
  expect(view.itemCount).toBe(0)
  expect(view.firstScoreDisplay).toBe('40')
  expect(view.bestScoreDisplay).toBe('48')

  const notReady = derivePosttestView({
    state: okState(),
    finalState: null,
    itemsState: itemsOk(0),
  })
  expect(notReady.showForm).toBe(false)
  expect(notReady.mode).toBe('unavailable')
})

test('posttest view: non-ok state reads never show the form', () => {
  for (const status of ['error', 'denied', 'unauthorized', 'not-configured'] as const) {
    const view = derivePosttestView({
      state: { status, unlocked: true },
      finalState: null,
      itemsState: itemsOk(),
    })
    expect(view.showForm).toBe(false)
    expect(view.mode).toBe('unavailable')
  }
})

test('items issue keys map every unavailable read to Thai copy and null when usable', () => {
  expect(posttestItemsIssueKey('ok', 50)).toBeNull()
  expect(posttestItemsIssueKey('ok', 0)).toBe('itemsEmpty')
  expect(posttestItemsIssueKey('empty', 0)).toBe('itemsEmpty')
  expect(posttestItemsIssueKey('error', 0)).toBe('itemsError')
  expect(posttestItemsIssueKey('denied', 0)).toBe('denied')
  expect(posttestItemsIssueKey('unauthorized', 0)).toBe('unauthorized')
  expect(posttestItemsIssueKey('not-configured', 0)).toBe('notConfigured')
})

test('course close links follow the reads: locked, unlocked, submitted and unavailable', () => {
  expect(deriveCourseCloseLinks({ finalTest: null, posttest: okState({ unlocked: false }), survey: okState({ unlocked: false }) }))
    .toEqual({ finalTest: 'locked', survey: 'locked' })
  expect(deriveCourseCloseLinks({ finalTest: null, posttest: okState(), survey: okState({ unlocked: false }) }))
    .toEqual({ finalTest: 'unlocked', survey: 'locked' })
  expect(deriveCourseCloseLinks({ finalTest: null, posttest: okState(), survey: okState() }))
    .toEqual({ finalTest: 'unlocked', survey: 'unlocked' })
  expect(deriveCourseCloseLinks({
    finalTest: finalState(),
    posttest: okState({ submitted: true }),
    survey: okState({ submitted: true }),
  })).toEqual({ finalTest: 'submitted', survey: 'submitted' })
  expect(deriveCourseCloseLinks({
    finalTest: finalState(),
    posttest: okState({ submitted: true }),
    survey: okState(),
  })).toEqual({ finalTest: 'submitted', survey: 'unlocked' })
  expect(deriveCourseCloseLinks({
    finalTest: finalState(),
    posttest: { status: 'error' },
    survey: { status: 'error' },
  })).toEqual({ finalTest: 'submitted', survey: 'unlocked' })
  expect(deriveCourseCloseLinks({
    finalTest: null,
    posttest: { status: 'error' },
    survey: { status: 'error' },
  })).toEqual({ finalTest: 'unavailable', survey: 'unavailable' })
})

test('posttest copy: Final Test wording, no stale Module 02 / single-attempt / immutable contradictions', () => {
  const allCopy = JSON.stringify(posttest)
  expect(allCopy).not.toContain('Module 02')
  expect(allCopy).not.toContain('Post-Test')
  expect(allCopy).not.toContain('Immutable')
  // "ทำได้ครั้งเดียว", "ทำซ้ำไม่ได้", "แบบประเมิน", "ไม่มี XP"
  expect(allCopy).not.toContain('\u0e17\u0e33\u0e44\u0e14\u0e49\u0e04\u0e23\u0e31\u0e49\u0e07\u0e40\u0e14\u0e35\u0e22\u0e27')
  expect(allCopy).not.toContain('\u0e17\u0e33\u0e0b\u0e49\u0e33\u0e44\u0e21\u0e48\u0e44\u0e14\u0e49')
  expect(allCopy).not.toContain('\u0e41\u0e1a\u0e1a\u0e1b\u0e23\u0e30\u0e40\u0e21\u0e34\u0e19')
  expect(allCopy).not.toContain('\u0e44\u0e21\u0e48\u0e21\u0e35 XP')
  expect(posttest.instrumentHeading).toBe('\u0e02\u0e49\u0e2d\u0e2a\u0e2d\u0e1a\u0e1b\u0e25\u0e32\u0e22\u0e20\u0e32\u0e04')
  expect(posttest.submitLabel).toBe('\u0e2a\u0e48\u0e07\u0e04\u0e33\u0e15\u0e2d\u0e1a')
  expect(posttest.immutableTag).toBe('\u0e2a\u0e16\u0e32\u0e19\u0e30: \u0e2a\u0e48\u0e07\u0e41\u0e25\u0e49\u0e27')
  expect(posttestStates.unlocked).toContain('\u0e02\u0e49\u0e2d\u0e2a\u0e2d\u0e1a\u0e1b\u0e25\u0e32\u0e22\u0e20\u0e32\u0e04')
  expect(String(posttest.retryFormHeading)).toContain('{n}')
})

test('posttest copy keeps the test-read keys and all visible values are Thai/non-empty', () => {
  for (const key of [
    'gateLabel', 'itemsLabel', 'submitLabel', 'linkSurvey', 'linkCourse', 'linkDashboard',
    'researchTag', 'rewardTag', 'instrumentHeading', 'unlockedSub', 'submittedSub',
    'receiptHeading', 'receiptSubmittedNote', 'firstScoreLabel', 'bestScoreLabel',
    'attemptsLabel', 'retryNote', 'firstAttemptHeading', 'firstAttemptNote',
    'retryFormHeading', 'retryFormNote', 'formLabelFirst', 'formLabelRetry',
    'submitRetryLabel', 'surveyLockedNote',
  ]) {
    expect(typeof posttest[key], `posttest.${key}`).toBe('string')
    expect(String(posttest[key]).length, `posttest.${key}`).toBeGreaterThan(0)
  }
  for (const key of ['locked', 'unlocked', 'itemsEmpty', 'itemsError', 'error', 'denied', 'unauthorized', 'notConfigured']) {
    expect(typeof posttestStates[key], `posttest.states.${key}`).toBe('string')
    expect(posttestStates[key]!.length, `posttest.states.${key}`).toBeGreaterThan(0)
  }
  // No raw ASCII diagnostics in visible state copy (e.g. no session, missing env).
  for (const value of Object.values(posttestStates)) {
    expect(value).not.toMatch(/no session|NEXT_PUBLIC|permission_denied|final_project_not_accepted/)
  }
})

test('course + survey + dashboard copy: close links are state-labelled and e2e keys stay', () => {
  for (const key of [
    'title', 'completed', 'notTaken', 'firstScore', 'bestScore', 'attempts',
    'linkSubmitted', 'linkUnlocked', 'linkLocked', 'linkUnavailable',
    'surveyLinkSubmitted', 'surveyLinkUnlocked', 'surveyLinkLocked', 'surveyLinkUnavailable',
  ]) {
    expect(typeof courseFinalTest[key], `course.finalTest.${key}`).toBe('string')
    expect(String(courseFinalTest[key]).length, `course.finalTest.${key}`).toBeGreaterThan(0)
  }
  expect(courseFinalTest.title).toBe('\u0e02\u0e49\u0e2d\u0e2a\u0e2d\u0e1a\u0e1b\u0e25\u0e32\u0e22\u0e20\u0e32\u0e04')
  expect(courseFinalTest.completed).toBe('\u0e17\u0e33\u0e41\u0e25\u0e49\u0e27')
  for (const key of ['finalLinksLabel', 'finalTestLink', 'surveyLink', 'finalTestCta', 'surveyCta', 'doneCta']) {
    expect(typeof loop[key], `home.loop.${key}`).toBe('string')
    expect(String(loop[key]).length, `home.loop.${key}`).toBeGreaterThan(0)
  }
  expect(String(survey.linkPostTest)).toBe(String(posttest.instrumentHeading))
  expect(survey.immutableTag).not.toContain('Immutable')
  expect(survey.states.unlocked).toContain('\u0e02\u0e49\u0e2d\u0e2a\u0e2d\u0e1a\u0e1b\u0e25\u0e32\u0e22\u0e20\u0e32\u0e04')
})

test('posttest page: form markers stay, form is gated by view state, no raw detail strings', () => {
  const page = read('app/[locale]/post-test/page.tsx')
  expect(page).toContain('data-ppg-posttest-form="posttest"')
  expect(page).toContain('data-ppg-posttest-submit="true"')
  expect(page).toContain('action="/api/posttest/submit"')
  expect(page).toContain('answerIdPrefix="posttest"')
  expect(page).toContain('data-ppg-posttest-receipt="true"')
  expect(page).toContain('data-ppg-posttest-mode={view.mode}')
  expect(page).toContain('data-ppg-posttest-attempt={attemptNumber}')
  expect(page).toContain('view.showForm ?')
  expect(page).toContain('data-ppg-link="survey"')
  expect(page).toContain('data-ppg-link="course"')
  expect(page).not.toContain('{state.detail}')
  expect(page).not.toContain('{itemsState.detail}')
  expect(page).not.toContain('{finalState.detail}')
  expect(page).not.toContain('states.submittedOnce')
  expect(page).not.toContain('immutableTag')
})

test('course page and dashboard carry stable links to the Final Test and Survey', () => {
  const course = read('app/[locale]/course/page.tsx')
  expect(course).toContain('readPosttestState')
  expect(course).toContain('readSurveyState')
  expect(course).toContain('deriveCourseCloseLinks')
  expect(course).toContain('href="/post-test"')
  expect(course).toContain('href="/survey"')
  expect(course).toContain('data-ppg-final-test-link="true"')
  expect(course).toContain('data-ppg-survey-link="true"')
  expect(course).toContain('data-ppg-final-test-state={finalTest ?')

  const home = read('app/[locale]/page.tsx')
  expect(home).toContain('data-ppg-hub="final-links"')
  expect(home).toContain('data-ppg-final-test-link="true"')
  expect(home).toContain('data-ppg-survey-link="true"')
  expect(home).toContain('href="/post-test"')
  expect(home).toContain('href="/survey"')
  expect(home.match(/data-ppg-cta="primary"/g)?.length).toBe(1)
})

test('Final Test/course close copy no longer references the retired Final Project', () => {
  const th = JSON.parse(readFileSync(`${process.cwd()}/messages/th.json`, 'utf8')) as {
    posttest: { states: Record<string, string> }
    course: { finalTest: Record<string, string> }
  }
  for (const value of [
    th.posttest.states.locked,
    th.posttest.states.unlocked,
    th.course.finalTest.linkLocked,
  ]) {
    expect(value).not.toMatch(/Final Project/i)
  }
})
