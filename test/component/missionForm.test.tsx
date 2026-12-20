/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { render, cleanup } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

afterEach(() => cleanup())

import thMessages from '../../messages/th.json'
import { MissionForm, type MissionQuestionRow } from '../../components/MissionForm'
import { MissionHistory } from '../../components/MissionHistory'
import { StageNode } from '../../components/StageNode'

const missionRows = (): MissionQuestionRow[] => {
  const rows: MissionQuestionRow[] = []
  for (let q = 1; q <= 6; q += 1) {
    for (const key of ['a', 'b', 'c']) {
      rows.push({
        module_key: 'chapter-01',
        order_index: q,
        option_key: key,
        prompt_th: `Prompt ${q}`,
        prompt_en: `Prompt ${q}`,
        option_th: `Option ${q}${key}`,
        option_en: `Option ${q}${key}`,
      })
    }
  }
  return rows
}

test('MissionForm renders 6 fieldset/legend questions with the prompt once and 3 clean option rows each', () => {
  const { container } = render(
    <MissionForm
      moduleKey="chapter-01"
      questions={missionRows()}
      locale="th"
      formLabel={thMessages.mission.formLabel}
      submitLabel={thMessages.mission.submitLabel}
    />,
  )
  const form = container.querySelector('form') as HTMLFormElement
  expect(form.getAttribute('method')).toBe('POST')
  expect(form.getAttribute('action')).toBe('/api/mission/submit')
  expect(form.getAttribute('data-ppg-mission-form')).toBe('mission')
  expect(form.getAttribute('aria-label')).toBe(thMessages.mission.formLabel)
  const moduleKey = form.querySelector('input[name="module_key"]') as HTMLInputElement
  expect(moduleKey.value).toBe('chapter-01')
  expect(moduleKey.hidden).toBe(true)

  const fieldsets = Array.from(form.querySelectorAll('fieldset'))
  expect(fieldsets).toHaveLength(6)
  const legends = fieldsets.map((fs) => fs.querySelector('legend') as HTMLElement)
  expect(legends).toHaveLength(6)
  for (let q = 1; q <= 6; q += 1) {
    const text = legends[q - 1].textContent ?? ''
    expect(text).toContain(`Prompt ${q}`)
    // prompt appears exactly once in the whole rendered form
    expect((form.textContent ?? '').split(`Prompt ${q}`).length - 1).toBe(1)
  }

  const radios = Array.from(form.querySelectorAll('input[type="radio"]')) as HTMLInputElement[]
  expect(radios).toHaveLength(18)
  expect(radios.slice(0, 3).map((r) => r.id)).toEqual(['answer_1_a', 'answer_1_b', 'answer_1_c'])
  expect(radios.slice(0, 3).map((r) => r.getAttribute('name'))).toEqual(['answer_1', 'answer_1', 'answer_1'])
  expect(radios.slice(0, 3).map((r) => r.value)).toEqual(['a', 'b', 'c'])
  expect(radios.every((r) => r.required)).toBe(true)

  const labels = Array.from(form.querySelectorAll('.ppg-sc-opt'))
  expect(labels).toHaveLength(18)
  for (const label of labels) {
    const text = label.textContent ?? ''
    const letter = label.querySelector('.ppg-sc-opt-letter')?.textContent
    expect(letter).toMatch(/^[A-C]$/)
    expect(text).toMatch(/^[A-C]Option \d[abc]$/)
    expect(text).not.toContain('Prompt')
  }
  const ctas = form.querySelectorAll('.ppg-cta[data-ppg-cta="primary"]')
  expect(ctas).toHaveLength(1)
  expect(ctas[0].tagName.toLowerCase()).toBe('button')
})

test('MissionHistory shows Thai outcomes in cells and accessible row names', () => {
  const { container } = render(
    <MissionHistory
      attempts={[
        { attempt_seq: 1, score_pct: 50, outcome: 'fail' },
        { attempt_seq: 2, score_pct: 100, outcome: 'pass' },
      ]}
      labels={{
        heading: thMessages.mission.historySection,
        attempt: thMessages.mission.historyAttempt,
        score: thMessages.mission.historyScore,
        outcome: thMessages.mission.historyOutcome,
        pass: thMessages.mission.outcomes.pass,
        fail: thMessages.mission.outcomes.fail,
      }}
    />,
  )
  const rows = Array.from(container.querySelectorAll('tbody tr'))
  expect(rows).toHaveLength(2)
  expect(rows[0].textContent).toContain(thMessages.mission.outcomes.fail)
  expect(rows[1].textContent).toContain(thMessages.mission.outcomes.pass)
  for (const row of rows) {
    const name = row.getAttribute('aria-label') ?? ''
    expect(name).not.toMatch(/\bfail\b|\bpass\b/i)
    expect(name).toContain(thMessages.mission.historyOutcome)
  }
  expect(rows[0].getAttribute('aria-label')).toContain(thMessages.mission.outcomes.fail)
  expect(rows[1].getAttribute('aria-label')).toContain(thMessages.mission.outcomes.pass)
})

test('StageNode accessible name carries state + visible progress and the mission link is guarded on locked nodes', () => {
  const { container, rerender } = render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <StageNode
        moduleKey="chapter-01"
        orderIndex={1}
        title="Chapter One"
        summary="Summary"
        progressText="progress-line"
        state="open"
        stateCopy="open-copy"
        href={{ pathname: '/course/[moduleKey]', params: { moduleKey: 'chapter-01' } }}
        missionHref={{ pathname: '/course/[moduleKey]/mission', params: { moduleKey: 'chapter-01' } }}
        missionLabel="mission-link-copy"
      />
    </NextIntlClientProvider>,
  )
  const node = container.querySelector('.ppg-stage-node') as HTMLElement
  const name = node.getAttribute('aria-label') ?? ''
  expect(name).toContain('open-copy')
  expect(name).toContain('Chapter One')
  expect(name).toContain('progress-line')
  const missionLink = node.querySelector('.ppg-stage-mission-link a') as HTMLAnchorElement
  expect(missionLink).toBeTruthy()
  expect(missionLink.getAttribute('href')).toBe('/course/chapter-01/mission')
  expect(missionLink.textContent).toBe('mission-link-copy')

  rerender(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <StageNode
        moduleKey="chapter-02"
        orderIndex={2}
        title="Chapter Two"
        summary="Summary"
        progressText="locked-progress"
        state="locked"
        stateCopy="locked-copy"
        missionHref={{ pathname: '/course/[moduleKey]/mission', params: { moduleKey: 'chapter-02' } }}
        missionLabel="mission-link-copy"
      />
    </NextIntlClientProvider>,
  )
  const lockedNode = container.querySelector('.ppg-stage-node') as HTMLElement
  expect(lockedNode.querySelector('a')).toBeNull()
})
