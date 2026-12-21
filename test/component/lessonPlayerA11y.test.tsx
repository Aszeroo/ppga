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
import { afterEach, test, expect } from 'vitest'

import { LessonPlayer } from '../../components/LessonPlayer'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const steps = [
  { orderIndex: 1, kind: 'objective' as const, body: 'objective body' },
  { orderIndex: 2, kind: 'explanation' as const, body: 'explanation body 2' },
  { orderIndex: 3, kind: 'explanation' as const, body: 'explanation body 3' },
]

function renderPlayer() {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <LessonPlayer lessonKey="chapter-01-lesson-01" steps={steps} locale="th" readAwarded={false} claimable={false} />
    </NextIntlClientProvider>,
  )
}

test('A11Y-02: step index buttons include the step number so repeated kinds stay distinct', () => {
  const { container } = renderPlayer()
  const buttons = [...container.querySelectorAll<HTMLButtonElement>('.ppg-step-index-item')]
  expect(buttons).toHaveLength(3)

  const kind = thMessages.lessonPlayer.kind
  const stepOf = (n: number) => thMessages.lessonPlayer.stepOf.replace('{current}', String(n)).replace('{total}', '3')
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    `${stepOf(1)} · ${kind.objective}`,
    `${stepOf(2)} · ${kind.explanation}`,
    `${stepOf(3)} · ${kind.explanation}`,
  ])
  // The two explanation buttons no longer share one identical name.
  expect(buttons[1].getAttribute('aria-label')).not.toBe(buttons[2].getAttribute('aria-label'))
  expect(buttons[0].getAttribute('aria-current')).toBe('step')
})

test('A11Y-02: the active mobile step is scrolled into view when the step changes', () => {
  const { container } = renderPlayer()
  const buttons = [...container.querySelectorAll<HTMLButtonElement>('.ppg-step-index-item')]

  const spy = vi.fn()
  buttons[2].scrollIntoView = spy

  fireEvent.click(buttons[2])

  expect(buttons[2].getAttribute('aria-current')).toBe('step')
  expect(spy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
})
