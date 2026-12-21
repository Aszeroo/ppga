import { describe, expect, test } from 'vitest'

import { buildRosterProgress, type ChapterMeta } from '../../lib/chapterProgress'
import {
  buildTeacherProgressChapters,
  buildTeacherProgressLearners,
  filterAndSortTeacherProgress,
  formatBangkokDate,
  type TeacherProgressLearner,
} from '../../lib/teacherProgress'

const chapterMetas: ChapterMeta[] = Array.from({ length: 9 }, (_, i) => ({
  chapter_key: `chapter-${String(i + 1).padStart(2, '0')}`,
  order_index: i + 1,
  title_th: `บทที่ ${i + 1}`,
  title_en: `Chapter ${i + 1}`,
  open: true,
}))

const learner = (overrides: Partial<TeacherProgressLearner> = {}): TeacherProgressLearner => ({
  learnerId: 'learner-1',
  studentId: '64110001',
  fullName: 'Learner One',
  cleared: 0,
  total: 9,
  current: { order: 1, titleTh: 'บทที่ 1', titleEn: 'Chapter 1' },
  finalTest: null,
  states: Array.from({ length: 9 }, () => 'not-started'),
  ...overrides,
})

describe('teacher progress summary', () => {
  test('builds compact chapter states and keeps the last Final Test date', () => {
    const roster = buildRosterProgress(
      [
        { id: 'learner-1', student_id: '64110001', full_name: 'Learner One' },
        { id: 'learner-2', student_id: '64110002', full_name: 'Learner Two' },
      ],
      chapterMetas,
      [
        {
          learner_id: 'learner-1',
          chapter_key: 'chapter-01',
          phase: 'pre',
          attempt_seq: 1,
          score: 5,
          item_count: 10,
          submitted_at: '2026-11-17T00:00:00Z',
        },
        {
          learner_id: 'learner-1',
          chapter_key: 'chapter-01',
          phase: 'post',
          attempt_seq: 1,
          score: 9,
          item_count: 10,
          submitted_at: '2026-11-17T01:00:00Z',
        },
      ],
      [{ learner_id: 'learner-1', module_key: 'chapter-01', status: 'complete' }],
      [{ learner_id: 'learner-1', instrument_version: '2026.11.1', score: 40, submitted_at: '2026-11-17T02:00:00Z' }],
      [{ learner_id: 'learner-1', attempt_no: 2, score: 42, submitted_at: '2026-11-17T03:00:00Z' }],
    )
    const learners = buildTeacherProgressLearners(roster)
    expect(learners).toHaveLength(2)
    expect(learners[0]!.states[0]).toBe('passed')
    expect(learners[0]!.states[1]).toBe('not-started')
    expect(learners[0]!.cleared).toBe(1)
    expect(learners[0]!.current).toEqual({ order: 2, titleTh: 'บทที่ 2', titleEn: 'Chapter 2' })
    expect(learners[0]!.finalTest).toEqual({
      completed: true,
      bestScore: 42,
      attempts: 2,
      lastSubmittedAt: '2026-11-17T03:00:00Z',
    })
    expect(learners[1]!.current?.order).toBe(1)
    expect(learners[1]!.states.every((state) => state === 'not-started')).toBe(true)

    const chapters = buildTeacherProgressChapters(chapterMetas)
    expect(chapters).toHaveLength(9)
    expect(chapters[0]).toEqual({
      key: 'chapter-01',
      order: 1,
      titleTh: 'บทที่ 1',
      titleEn: 'Chapter 1',
    })
  })

  test('marks an in-progress pre-test chapter and only counts cleared as passed + mission complete', () => {
    const roster = buildRosterProgress(
      [{ id: 'learner-1', student_id: '64110001', full_name: 'Learner One' }],
      chapterMetas,
      [
        {
          learner_id: 'learner-1',
          chapter_key: 'chapter-01',
          phase: 'pre',
          attempt_seq: 1,
          score: 4,
          item_count: 10,
          submitted_at: '2026-11-17T00:00:00Z',
        },
        {
          learner_id: 'learner-1',
          chapter_key: 'chapter-02',
          phase: 'post',
          attempt_seq: 1,
          score: 9,
          item_count: 10,
          submitted_at: '2026-11-17T00:00:00Z',
        },
      ],
      [],
    )
    const [summary] = buildTeacherProgressLearners(roster)
    expect(summary!.states[0]).toBe('in-progress')
    // post passed without the mission row is not cleared
    expect(summary!.states[1]).toBe('not-started')
    expect(summary!.cleared).toBe(0)
  })
})

describe('teacher progress filter and sort', () => {
  const learners: TeacherProgressLearner[] = [
    learner({
      learnerId: 'a',
      studentId: '64110003',
      fullName: 'Somchai C',
      cleared: 2,
      states: ['passed', 'passed', ...Array.from({ length: 7 }, () => 'not-started' as const)],
      current: { order: 3, titleTh: 'บทที่ 3', titleEn: 'Chapter 3' },
      finalTest: { completed: true, bestScore: 35, attempts: 1, lastSubmittedAt: null },
    }),
    learner({
      learnerId: 'b',
      studentId: '64110001',
      fullName: 'Suda A',
      cleared: 0,
      states: Array.from({ length: 9 }, () => 'not-started' as const),
    }),
    learner({
      learnerId: 'c',
      studentId: '64110002',
      fullName: 'Anan B',
      cleared: 9,
      states: Array.from({ length: 9 }, () => 'passed' as const),
      current: null,
      finalTest: { completed: true, bestScore: 48, attempts: 2, lastSubmittedAt: null },
    }),
  ]

  test('search matches name or student id, and status filters classify learners', () => {
    expect(filterAndSortTeacherProgress(learners, { search: 'suda' }).map((l) => l.learnerId)).toEqual(['b'])
    expect(filterAndSortTeacherProgress(learners, { search: '64110003' }).map((l) => l.learnerId)).toEqual(['a'])
    expect(filterAndSortTeacherProgress(learners, { filter: 'cleared' }).map((l) => l.learnerId)).toEqual(['c'])
    expect(filterAndSortTeacherProgress(learners, { filter: 'not-started' }).map((l) => l.learnerId)).toEqual(['b'])
    expect(filterAndSortTeacherProgress(learners, { filter: 'in-progress' }).map((l) => l.learnerId)).toEqual(['a'])
    expect(filterAndSortTeacherProgress(learners, { search: 'no such' })).toEqual([])
  })

  test('sorting by student id, name, progress and Final Test score', () => {
    expect(filterAndSortTeacherProgress(learners).map((l) => l.learnerId)).toEqual(['b', 'c', 'a'])
    expect(filterAndSortTeacherProgress(learners, { sort: 'name' }).map((l) => l.learnerId)).toEqual(['c', 'a', 'b'])
    expect(filterAndSortTeacherProgress(learners, { sort: 'progress' }).map((l) => l.learnerId)).toEqual(['c', 'a', 'b'])
    expect(filterAndSortTeacherProgress(learners, { sort: 'final-test' }).map((l) => l.learnerId)).toEqual(['c', 'a', 'b'])
  })

  test('formats Final Test timestamps in Bangkok time', () => {
    // 2026-11-17T20:00:00Z is 03:00 on 18 Nov in Bangkok.
    expect(formatBangkokDate('2026-11-17T20:00:00Z', 'en')).toBe('18 Nov 2026')
    expect(formatBangkokDate('2026-11-17T02:00:00Z', 'th')).toContain('2569')
    expect(formatBangkokDate(null)).toBe('')
    expect(formatBangkokDate('not-a-date')).toBe('')
  })
})
