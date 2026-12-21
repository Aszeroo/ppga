/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => undefined, replace: () => undefined }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { cleanup, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, test, expect } from 'vitest'

import { LessonPlayer } from '../../components/LessonPlayer'
import type { LessonStep } from '../../lib/lessonSteps'
import { lessonStorageKey } from '../../lib/persistPosition'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

beforeEach(() => {
  window.sessionStorage.clear()
})

const steps: LessonStep[] = [
  { orderIndex: 1, kind: 'objective', body: 'objective body' },
  { orderIndex: 2, kind: 'explanation', body: 'explanation body 2' },
  { orderIndex: 3, kind: 'explanation', body: 'explanation body 3' },
]

const lessonKey = 'chapter-01-lesson-01'

function renderPlayer(inputSteps: LessonStep[] = steps) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <LessonPlayer lessonKey={lessonKey} steps={inputSteps} locale="th" readAwarded={false} claimable={false} />
    </NextIntlClientProvider>,
  )
}

test('restores the saved step after mount without stealing heading focus; later changes persist', () => {
  const focusSpy = vi.fn()
  const originalFocus = HTMLElement.prototype.focus
  HTMLElement.prototype.focus = focusSpy
  try {
    window.sessionStorage.setItem(lessonStorageKey(lessonKey), '2')
    const { container } = renderPlayer()
    const player = container.querySelector('.ppg-lesson-player')!
    expect(player.getAttribute('data-ppg-step-index')).toBe('3')
    expect(focusSpy).not.toHaveBeenCalled()

    const indexButtons = [...container.querySelectorAll<HTMLButtonElement>('.ppg-step-index-item')]
    fireEvent.click(indexButtons[0])
    expect(player.getAttribute('data-ppg-step-index')).toBe('1')
    expect(focusSpy).toHaveBeenCalled()
    expect(window.sessionStorage.getItem(lessonStorageKey(lessonKey))).toBe('0')
  } finally {
    HTMLElement.prototype.focus = originalFocus
  }
})

test('persists the reader position across unmount/remount (reload)', () => {
  const first = renderPlayer()
  const indexButtons = [...first.container.querySelectorAll<HTMLButtonElement>('.ppg-step-index-item')]
  fireEvent.click(indexButtons[1])
  expect(first.container.querySelector('.ppg-lesson-player')?.getAttribute('data-ppg-step-index')).toBe('2')
  expect(window.sessionStorage.getItem(lessonStorageKey(lessonKey))).toBe('1')
  first.unmount()

  const second = renderPlayer()
  expect(second.container.querySelector('.ppg-lesson-player')?.getAttribute('data-ppg-step-index')).toBe('2')
})

test('malformed or out-of-range stored steps are ignored or clamped', () => {
  window.sessionStorage.setItem(lessonStorageKey(lessonKey), 'not-a-number')
  const first = renderPlayer()
  expect(first.container.querySelector('.ppg-lesson-player')?.getAttribute('data-ppg-step-index')).toBe('1')
  first.unmount()
  cleanup()

  window.sessionStorage.setItem(lessonStorageKey(lessonKey), '99')
  const second = renderPlayer()
  expect(second.container.querySelector('.ppg-lesson-player')?.getAttribute('data-ppg-step-index')).toBe('3')
  expect(window.sessionStorage.getItem(lessonStorageKey(lessonKey))).toBe('2')
})

test('a reused player switches storage keys without writing the old step into the new key', () => {
  const first = renderPlayer()
  const indexButtons = [...first.container.querySelectorAll<HTMLButtonElement>('.ppg-step-index-item')]
  fireEvent.click(indexButtons[2])
  expect(window.sessionStorage.getItem(lessonStorageKey(lessonKey))).toBe('2')

  const nextLessonKey = 'chapter-02-lesson-01'
  window.sessionStorage.setItem(lessonStorageKey(nextLessonKey), '1')
  first.rerender(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <LessonPlayer lessonKey={nextLessonKey} steps={steps} locale="th" readAwarded={false} claimable={false} />
    </NextIntlClientProvider>,
  )

  expect(first.container.querySelector('.ppg-lesson-player')?.getAttribute('data-ppg-step-index')).toBe('2')
  expect(window.sessionStorage.getItem(lessonStorageKey(nextLessonKey))).toBe('1')
  expect(window.sessionStorage.getItem(lessonStorageKey(lessonKey))).toBe('2')
})

test('restoring a saved step on a narrow viewport does not scroll; a real step click does', () => {
  const scrollIntoView = vi.fn()
  const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: scrollIntoView,
  })
  const originalMatchMedia = window.matchMedia
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
  try {
    window.sessionStorage.setItem(lessonStorageKey(lessonKey), '2')
    const { container } = renderPlayer()
    const player = container.querySelector('.ppg-lesson-player')!
    expect(player.getAttribute('data-ppg-step-index')).toBe('3')
    expect(scrollIntoView).not.toHaveBeenCalled()

    const indexButtons = [...container.querySelectorAll<HTMLButtonElement>('.ppg-step-index-item')]
    fireEvent.click(indexButtons[0])
    expect(player.getAttribute('data-ppg-step-index')).toBe('1')
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
  } finally {
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
    } else {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView
    }
    if (originalMatchMedia) {
      window.matchMedia = originalMatchMedia
    } else {
      delete (window as unknown as { matchMedia?: unknown }).matchMedia
    }
  }
})

test('the mini-check radiogroup is named by the prompt element id, not a duplicate string', () => {
  const checkSteps: LessonStep[] = [
    {
      orderIndex: 4,
      kind: 'check',
      body: '',
      check: {
        prompt: 'Which view?',
        options: [
          { optionKey: 'a', label: 'Normal' },
          { optionKey: 'b', label: 'Slide Sorter' },
        ],
      },
    },
  ]
  const { container } = renderPlayer(checkSteps)
  const group = container.querySelector('[role="radiogroup"]') as HTMLElement
  expect(group).not.toBeNull()
  expect(group.getAttribute('aria-label')).toBeNull()
  const labelledBy = group.getAttribute('aria-labelledby')
  expect(labelledBy).toBe('mini_prompt_4')
  const prompt = container.querySelector(`#${labelledBy}`)
  expect(prompt?.textContent).toBe('Which view?')
  expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(2)
})
