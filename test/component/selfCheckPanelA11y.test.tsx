/**
 * @vit-environment jsdom
 */
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import { SelfCheckPanel, type SelfCheckRow } from '../../components/SelfCheckPanel'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const rows: SelfCheckRow[] = [
  { orderIndex: 1, optionKey: 'a', stem: 'Where is New?', option: 'Home tab' },
  { orderIndex: 1, optionKey: 'b', stem: 'Where is New?', option: 'Insert tab' },
  { orderIndex: 2, optionKey: 'a', stem: 'What saves?', option: 'Ctrl+S' },
]

function renderPanel() {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <SelfCheckPanel
        lessonKey="module-01-lesson-01"
        rows={rows}
        sectionLabel="Self-Check"
        submitLabel="Submit"
        outcome="retry"
        outcomeCopy="Try again"
        retryCopy="Retry freely"
      />
    </NextIntlClientProvider>,
  )
}

test('each SelfCheck question group is a radiogroup named by its prompt id', () => {
  const { container } = renderPanel()
  const groups = [...container.querySelectorAll<HTMLElement>('[role="radiogroup"]')]
  expect(groups).toHaveLength(2)
  const prompts = [...container.querySelectorAll<HTMLElement>('.ppg-sc-question')]
  expect(prompts).toHaveLength(2)

  groups.forEach((group, i) => {
    expect(group.getAttribute('aria-labelledby')).toBe(prompts[i].id)
    expect(prompts[i].id).toBe(`selfcheck_prompt_${i + 1}`)
    expect(prompts[i].textContent).toContain(i === 0 ? 'Where is New?' : 'What saves?')
    expect(group.getAttribute('aria-required')).toBe('true')
    // The visual numeral tile is decoration, not part of the accessible name.
    expect(prompts[i].querySelector('.ppg-xp-numeral')?.getAttribute('aria-hidden')).toBe('true')
  })
})

test('native radios stay required with the shipped POST field names and ids', () => {
  const { container } = renderPanel()
  const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
  expect(radios.map((radio) => radio.id)).toEqual(['answer_1_a', 'answer_1_b', 'answer_2_a'])
  expect(radios.map((radio) => radio.getAttribute('name'))).toEqual(['answer_1', 'answer_1', 'answer_2'])
  expect(radios.map((radio) => radio.value)).toEqual(['a', 'b', 'a'])
  for (const radio of radios) {
    expect(radio.required).toBe(true)
    expect(radio.hasAttribute('aria-invalid')).toBe(false)
  }
  const form = container.querySelector('form')!
  expect(form.getAttribute('method')).toBe('POST')
  expect(form.getAttribute('action')).toBe('/api/self-check/submit')
  expect((form.querySelector('input[name="lesson_key"]') as HTMLInputElement).value).toBe('module-01-lesson-01')
})
