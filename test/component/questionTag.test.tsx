/**
 * PPGA #99 copy contract: `questionTag` carries the question number as a
 * message placeholder (`ข้อที่ {n}`), so the pages pass the number INTO the
 * message instead of appending it after the translated tag. Appending used to
 * render the literal placeholder (`ข้อที่ {n} 1`).
 */
import type { ReactNode } from 'react'

import { render, cleanup } from '@testing-library/react'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import { Badge } from '../../components/Badge'
import { PreTestItems, type PreTestItem } from '../../components/PreTestItems'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const makeItems = (count: number): PreTestItem[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `item-${i + 1}`,
    th: { prompt: `Thai prompt ${i + 1}`, choices: { A: 'ก', B: 'ข', C: 'ค' } },
    en: { prompt: `English prompt ${i + 1}`, choices: { A: 'A', B: 'B', C: 'C' } },
  }))

function InstrumentList({ namespace }: { namespace: 'pretest' | 'posttest' }) {
  const t = useTranslations(namespace)
  return (
    <PreTestItems
      items={makeItems(3)}
      locale="th"
      questionTag={(n) => t('questionTag', { n: String(n) })}
      itemProgress={(n, total) => t('itemProgress', { n: String(n), total: String(total) })}
      answerForQuestion={(n) => t('answerForQuestion', { n: String(n) })}
    />
  )
}

function SurveyTag({ n }: { n: number }) {
  const t = useTranslations('survey')
  return <Badge text={t('questionTag', { n: String(n) })} tone="neutral" />
}

function ChapterTestTag({ n }: { n: number }) {
  const t = useTranslations('chapterTest')
  return (
    <>
      <Badge text={t('questionTag', { n: String(n) })} tone="neutral" />
      <p>{t('questionTag', { n: String(n) })}: prompt</p>
    </>
  )
}

function renderWith(node: ReactNode) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      {node}
    </NextIntlClientProvider>,
  )
}

const badgeTexts = (container: HTMLElement) =>
  [...container.querySelectorAll('.ppg-badge')].map((badge) => badge.textContent)

test.each([
  ['pretest', 'ข้อที่ 3'],
  ['posttest', 'ข้อที่ 3'],
] as const)('%s renders the tag with the number inside the message', (namespace, expected) => {
  const { container } = renderWith(<InstrumentList namespace={namespace} />)
  expect(badgeTexts(container)[4]).toBe(expected)
  expect(container.textContent).not.toContain('{n}')
})

test('survey tag renders ข้อที่ 3', () => {
  const { container } = renderWith(<SurveyTag n={3} />)
  expect(container.textContent).toBe('ข้อที่ 3')
})

test('chapter-test badge and feedback pass the number through', () => {
  const th = renderWith(<ChapterTestTag n={3} />)
  expect(th.container.textContent).toContain('ข้อคำถาม 3: prompt')
  expect(th.container.textContent).not.toContain('{n}')
})
