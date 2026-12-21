import { describe, expect, test } from 'vitest'
import fs from 'node:fs'

import {
  deriveLessonReadPolicy,
  initialLessonReadState,
  isLessonReadCompleted,
  lessonReadCopyKey,
  lessonReadStateFromResponse,
} from '../../lib/lessonRead'
import { lessonModuleKey } from '../../lib/contentKeys'

const read = (file: string) => fs.readFileSync(file, 'utf8')

describe('lesson read claim state', () => {
  test('a lesson already in the ledger starts claimed, never idle', () => {
    expect(initialLessonReadState(true)).toBe('already')
    expect(initialLessonReadState(false)).toBe('idle')
  })

  test('a successful first claim is awarded', () => {
    expect(lessonReadStateFromResponse(true, { ok: true, awarded: true, already: false })).toBe('awarded')
  })

  test('a replay is already claimed, never awarded again', () => {
    expect(lessonReadStateFromResponse(true, { ok: true, awarded: false, already: true })).toBe('already')
  })

  test('a failed or malformed response is an error', () => {
    expect(lessonReadStateFromResponse(false, { ok: false })).toBe('error')
    expect(lessonReadStateFromResponse(true, null)).toBe('error')
    expect(lessonReadStateFromResponse(true, { ok: true })).toBe('error')
    expect(lessonReadStateFromResponse(true, { ok: false, awarded: true })).toBe('error')
  })

  test('the copy key names the state', () => {
    expect(lessonReadCopyKey('idle')).toBe('button')
    expect(lessonReadCopyKey('pending')).toBe('pending')
    expect(lessonReadCopyKey('awarded')).toBe('awarded')
    expect(lessonReadCopyKey('already')).toBe('already')
    expect(lessonReadCopyKey('error')).toBe('error')
  })
})

describe('LEARN-05 D2: completed-lesson reading reward policy', () => {
  test('a learner keeps the claim only while the lesson is in progress', () => {
    expect(deriveLessonReadPolicy({ isLearner: true, readAwarded: false, lessonCompleted: false })).toBe('open')
    expect(deriveLessonReadPolicy({ isLearner: true, readAwarded: false, lessonCompleted: true })).toBe('closed')
    // an existing ledger row is preserved as already claimed (never revoked).
    expect(deriveLessonReadPolicy({ isLearner: true, readAwarded: true, lessonCompleted: true })).toBe('claimed')
    expect(deriveLessonReadPolicy({ isLearner: true, readAwarded: true, lessonCompleted: false })).toBe('claimed')
    // staff never see a claim control.
    expect(deriveLessonReadPolicy({ isLearner: false, readAwarded: false, lessonCompleted: false })).toBe('staff')
  })

  test('chapter completion is the passed post-test (attempt or reward ledger), never Mission alone', () => {
    const base = {
      moduleKey: 'chapter-01',
      chapterPostPassed: false,
      chapterRewardRecorded: false,
      moduleMissionComplete: false,
    }
    expect(isLessonReadCompleted(base)).toBe(false)
    expect(isLessonReadCompleted({ ...base, chapterPostPassed: true })).toBe(true)
    expect(isLessonReadCompleted({ ...base, chapterRewardRecorded: true })).toBe(true)
    // A mission row before the post-test does not close the in-progress claim.
    expect(isLessonReadCompleted({ ...base, moduleMissionComplete: true })).toBe(false)
    // The completed Final Test closes every lesson's read claim.
    expect(isLessonReadCompleted({ ...base, courseCompleted: true })).toBe(true)
    // Legacy module spine: the module's own completion closes it.
    expect(isLessonReadCompleted({
      moduleKey: 'module-01',
      chapterPostPassed: false,
      chapterRewardRecorded: false,
      moduleMissionComplete: true,
    })).toBe(true)
    expect(isLessonReadCompleted({
      moduleKey: 'module-01',
      chapterPostPassed: true,
      chapterRewardRecorded: true,
      moduleMissionComplete: false,
    })).toBe(false)
  })

  test('2300 XP invariant: the completed learner has 27 closed lessons and no retroactive +540 XP', () => {
    const lessonKeys = Array.from({ length: 9 }, (_, chapter) => {
      const chapterKey = `chapter-${String(chapter + 1).padStart(2, '0')}`
      return [1, 2, 3].map((lesson) => `${chapterKey}-lesson-${String(lesson).padStart(2, '0')}`)
    }).flat()
    expect(lessonKeys).toHaveLength(27)

    let retroactiveXp = 0
    for (const lessonKey of lessonKeys) {
      const moduleKey = lessonModuleKey(lessonKey)
      expect(moduleKey).not.toBeNull()
      const completed = isLessonReadCompleted({
        moduleKey: moduleKey!,
        chapterPostPassed: true,
        chapterRewardRecorded: true,
        moduleMissionComplete: true,
        courseCompleted: true,
      })
      const policy = deriveLessonReadPolicy({
        isLearner: true,
        readAwarded: false,
        lessonCompleted: completed,
      })
      expect(policy, lessonKey).toBe('closed')
      if (policy === 'open') retroactiveXp += 20
    }

    // No backfill, no per-learner ledger mutation: 64110001 stays at 2300 XP
    // (the 27 x 20 = 540 potential would have broken the invariant).
    const baseXp = 2300
    expect(retroactiveXp).toBe(0)
    expect(baseXp + retroactiveXp).toBe(2300)
    expect(baseXp + lessonKeys.length * 20).toBe(2840)
  })

  test('claim idempotency stays at the RPC ledger PK and the server gate blocks new completed-lesson claims', () => {
    const migration = read('supabase/migrations/20261221000100_role_session_authority.sql')
    const start = migration.indexOf('CREATE OR REPLACE FUNCTION public.ppg_mark_lesson_read')
    expect(start).toBeGreaterThan(-1)
    const end = migration.indexOf('$$;', start)
    const fn = migration.slice(start, end)
    expect(fn).toContain("values (v_uid, 'lesson_read', p_lesson_key, 20)")
    expect(fn).toContain('on conflict (learner_id, event_type, event_ref) do nothing')
    expect(fn).toContain("'already', true")

    const server = read('lib/sup/lessonRead.ts')
    expect(server).toContain('lesson_completed')
    expect(server).toContain('readLessonCompletionRecorded')
    expect(server).toContain('lessonModuleKey(lessonKey)')
    // The completion gate runs before the RPC call; an existing ledger row
    // skips it so the RPC can answer already=true idempotently.
    expect(server.indexOf('readLessonCompletionRecorded(sup, uid, moduleKey)'))
      .toBeLessThan(server.indexOf("sup.rpc(\n    'ppg_mark_lesson_read'"))

    // The UI gate: lesson page computes readClosed from the same pure policy.
    const page = read('app/[locale]/course/[moduleKey]/[lessonKey]/page.tsx')
    expect(page).toContain('deriveLessonReadPolicy')
    expect(page).toContain('isLessonReadCompleted')
    expect(page).toContain('readClosed={readClosed}')
  })
})
