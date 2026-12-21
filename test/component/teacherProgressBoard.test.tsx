/**
 * @vit-environment jsdom
 */
import { afterEach, beforeAll, expect, test, vi } from 'vitest'

import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { TeacherProgressBoard } from '../../components/TeacherProgressBoard'
import type { TeacherProgressChapterMeta, TeacherProgressLearner } from '../../lib/teacherProgress'

import thMessages from '../../messages/th.json'

const LEARNER_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const LEARNER_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const LEARNER_C = 'cccccccc-cccc-cccc-cccc-cccccccccccc'

const chapters: TeacherProgressChapterMeta[] = Array.from({ length: 9 }, (_, i) => ({
  key: `chapter-${String(i + 1).padStart(2, '0')}`,
  order: i + 1,
  titleTh: `บทที่ ${i + 1}`,
  titleEn: `Chapter ${i + 1}`,
}))

const learner = (overrides: Partial<TeacherProgressLearner> = {}): TeacherProgressLearner => ({
  learnerId: LEARNER_A,
  studentId: '64110001',
  fullName: 'Learner One',
  cleared: 2,
  total: 9,
  current: { order: 3, titleTh: 'บทที่ 3', titleEn: 'Chapter 3' },
  finalTest: {
    completed: true,
    bestScore: 40,
    attempts: 1,
    lastSubmittedAt: '2026-11-17T02:00:00Z',
  },
  states: [
    'passed', 'passed',
    'not-started', 'not-started', 'not-started', 'not-started', 'not-started', 'not-started', 'not-started',
  ],
  ...overrides,
})

const learners: TeacherProgressLearner[] = [
  learner(),
  learner({
    learnerId: LEARNER_B,
    studentId: '64110002',
    fullName: 'Learner Two',
    cleared: 0,
    current: { order: 1, titleTh: 'บทที่ 1', titleEn: 'Chapter 1' },
    finalTest: null,
    states: Array.from({ length: 9 }, () => 'not-started'),
  }),
  learner({
    learnerId: LEARNER_C,
    studentId: '64110003',
    fullName: 'Learner Three',
    cleared: 9,
    current: null,
    finalTest: { completed: true, bestScore: 48, attempts: 2, lastSubmittedAt: '2026-11-18T03:00:00Z' },
    states: Array.from({ length: 9 }, () => 'passed'),
  }),
]

const detailChapters = chapters.map((chapter, index) => ({
  chapter_key: chapter.key,
  order_index: chapter.order,
  title_th: chapter.titleTh,
  title_en: chapter.titleEn,
  pre: {
    submitted: index < 2,
    best_score: index < 2 ? 5 : null,
    item_count: index < 2 ? 10 : 0,
    passed: false,
  },
  post: {
    submitted: index < 2,
    best_score: index < 2 ? 9 : null,
    item_count: index < 2 ? 10 : 0,
    passed: index < 2,
  },
  mission_complete: index < 2,
}))

beforeAll(() => {
  // jsdom has no modal dialog implementation; mirror the two methods the
  // component relies on (open/close + the native close event).
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    }
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderBoard() {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <TeacherProgressBoard
        learners={learners}
        chapters={chapters}
        closeLabel={thMessages.reward.dismiss}
        locale="th"
      />
    </NextIntlClientProvider>,
  )
}

function cardIds(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-ppg-learner]')].map(
    (element) => element.getAttribute('data-ppg-learner') ?? '',
  )
}

test('initial render ships cards and summaries without any dialog detail table', () => {
  const { container } = renderBoard()
  expect(cardIds(container)).toEqual([LEARNER_A, LEARNER_B, LEARNER_C])
  expect(container.querySelectorAll('table').length).toBe(0)
  expect(container.querySelectorAll('[data-ppg-chapter-row]').length).toBe(0)
  expect(container.querySelector('[data-ppg-progress-count]')?.textContent).toContain('3')
  expect(container.textContent).toContain('ผ่านแล้ว 2/9 บท')
  expect(container.textContent).toContain('คะแนนดีที่สุด 40')
  expect(container.textContent).toContain('2569')
})

test('search, status filter and sort work over the class roster', () => {
  const { container } = renderBoard()
  const search = container.querySelector('[data-ppg-progress-search]') as HTMLInputElement
  const filter = container.querySelector('[data-ppg-progress-filter]') as HTMLSelectElement
  const sort = container.querySelector('[data-ppg-progress-sort]') as HTMLSelectElement

  fireEvent.change(search, { target: { value: 'Learner Two' } })
  expect(cardIds(container)).toEqual([LEARNER_B])
  expect(container.querySelector('[data-ppg-progress-count]')?.textContent).toContain('1')

  fireEvent.change(search, { target: { value: '' } })
  expect(cardIds(container)).toHaveLength(3)

  fireEvent.change(filter, { target: { value: 'cleared' } })
  expect(cardIds(container)).toEqual([LEARNER_C])
  fireEvent.change(filter, { target: { value: 'not-started' } })
  expect(cardIds(container)).toEqual([LEARNER_B])
  fireEvent.change(filter, { target: { value: 'in-progress' } })
  expect(cardIds(container)).toEqual([LEARNER_A])
  fireEvent.change(filter, { target: { value: 'all' } })

  fireEvent.change(sort, { target: { value: 'progress' } })
  expect(cardIds(container)).toEqual([LEARNER_C, LEARNER_A, LEARNER_B])
  fireEvent.change(sort, { target: { value: 'final-test' } })
  expect(cardIds(container)[0]).toBe(LEARNER_C)

  fireEvent.change(search, { target: { value: 'no-such-learner' } })
  expect(cardIds(container)).toEqual([])
  expect(container.querySelector('[data-ppg-progress-empty]')?.textContent).toBe(
    thMessages.teacherProgress.noResults,
  )
})

test('opening a learner dialog fetches the detail table lazily and pills have no tab stop', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    expect(String(input)).toBe(`/api/teacher/progress/${LEARNER_A}`)
    return {
      ok: true,
      json: async () => ({ ok: true, chapters: detailChapters }),
    } as Response
  })
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderBoard()
  const card = container.querySelector(`[data-ppg-learner="${LEARNER_A}"]`) as HTMLElement
  const trigger = within(card).getByRole('button', { name: /Learner One/ })
  fireEvent.click(trigger)

  expect(fetchMock).toHaveBeenCalledTimes(1)
  const dialog = card.querySelector('dialog') as HTMLDialogElement
  expect(dialog.hasAttribute('open')).toBe(true)

  await waitFor(() => {
    expect(card.querySelectorAll('[data-ppg-chapter-row]').length).toBe(9)
  })
  const rows = card.querySelectorAll('[data-ppg-chapter-row]')
  expect(rows[0]?.getAttribute('data-ppg-chapter-row')).toBe('chapter-01')
  const post = rows[0]?.querySelector('[data-ppg-dialog-phase="post"]')
  expect(post?.textContent).toBe('9/10')
  expect(post?.getAttribute('data-passed')).toBe('true')

  const pills = card.querySelectorAll('.ppg-status-pill')
  expect(pills.length).toBe(9)
  for (const pill of pills) {
    expect(pill.getAttribute('tabindex')).toBeNull()
  }

  // Event handler closes the dialog without leaving a table behind once the
  // next dialog opens its own detail.
  const closeButton = card.querySelector('.ppg-teacher-dialog-close') as HTMLButtonElement
  fireEvent.click(closeButton)
  expect(dialog.hasAttribute('open')).toBe(false)
})
