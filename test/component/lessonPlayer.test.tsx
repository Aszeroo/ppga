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

import { render, cleanup } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import { LessonPlayer } from '../../components/LessonPlayer'
import type { LessonStep } from '../../lib/lessonSteps'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const summaryStep: LessonStep[] = [
  { orderIndex: 5, kind: 'summary', body: 'summary body' },
]

function renderPlayer(props: {
  readAwarded?: boolean
  claimable?: boolean
  readClosed?: boolean
}) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <LessonPlayer
        lessonKey="chapter-01-lesson-01"
        steps={summaryStep}
        locale="th"
        readAwarded={props.readAwarded ?? false}
        claimable={props.claimable ?? true}
        readClosed={props.readClosed ?? false}
      />
    </NextIntlClientProvider>,
  )
}

test('an in-progress learner still sees the +20 read claim button', () => {
  const { container } = renderPlayer({ readClosed: false })
  const button = container.querySelector('[data-ppg-cta="lesson-read"]')
  expect(button).not.toBeNull()
  expect(container.querySelector('[data-ppg-read-claim="idle"]')).not.toBeNull()
  expect(button?.textContent).toBe(thMessages.lessonPlayer.readClaim.button)
  expect(container.textContent).not.toContain(thMessages.lessonPlayer.readClaim.closed)
})

test('a completed lesson closes the claim: no button, explicit non-crediting policy copy', () => {
  const { container } = renderPlayer({ readClosed: true })
  expect(container.querySelector('[data-ppg-cta="lesson-read"]')).toBeNull()
  expect(container.querySelector('[data-ppg-read-button="true"]')).toBeNull()
  expect(container.querySelector('[data-ppg-read-claim="closed"]')).not.toBeNull()
  const state = container.querySelector('[data-ppg-read-state="closed"]')
  expect(state).not.toBeNull()
  expect(state?.textContent).toBe(thMessages.lessonPlayer.readClaim.closed)
  // The policy copy is Thai and non-empty (no raw key leak).
  expect(thMessages.lessonPlayer.readClaim.closed.length).toBeGreaterThan(0)
  expect(thMessages.lessonPlayer.readClaim.closed).not.toContain('readClaim.')
})

test('an existing ledger row still shows already claimed even on a completed lesson', () => {
  const { container } = renderPlayer({ readAwarded: true, readClosed: true })
  expect(container.querySelector('[data-ppg-cta="lesson-read"]')).toBeNull()
  const state = container.querySelector('[data-ppg-read-state="already"]')
  expect(state).not.toBeNull()
  expect(state?.textContent).toBe(thMessages.lessonPlayer.readClaim.already)
})

test('staff read the lesson with no claim control or closed note', () => {
  const { container } = renderPlayer({ claimable: false, readClosed: false })
  expect(container.querySelector('[data-ppg-read-claim]')).toBeNull()
  expect(container.querySelector('[data-ppg-cta="lesson-read"]')).toBeNull()
})
