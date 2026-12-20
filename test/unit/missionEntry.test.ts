import { test, expect } from 'vitest'
import fs from 'node:fs'

import thMessages from '../../messages/th.json'
import { groupMissionQuestions, type MissionQuestionRow } from '../../components/MissionForm'

/**
 * LEARN-02: the Knowledge Mission entry/accessibility copy contracts — the
 * question rows group by `order_index` with the prompt kept once, the Thai
 * copy carries no legacy module/Self-Check vocabulary or raw outcome words,
 * and every learner surface exposes a mission link.
 */
const base = process.cwd()
const read = (file: string) => fs.readFileSync(`${base}/${file}`, 'utf8')

const row = (
  order: number,
  key: string,
  prompt = `Prompt ${order}`,
  option = `Option ${order}-${key}`,
): MissionQuestionRow => ({
  module_key: 'chapter-01',
  order_index: order,
  option_key: key,
  prompt_th: prompt,
  prompt_en: prompt,
  option_th: option,
  option_en: option,
})

test('groupMissionQuestions groups 6x3 rows by order_index, keeps one prompt per question and sorts options', () => {
  const rows: MissionQuestionRow[] = []
  for (let q = 6; q >= 1; q -= 1) {
    for (const key of ['c', 'a', 'b']) rows.push(row(q, key))
  }
  const groups = groupMissionQuestions(rows)
  expect(groups).toHaveLength(6)
  expect(groups.map((g) => g.orderIndex)).toEqual([1, 2, 3, 4, 5, 6])
  for (const group of groups) {
    expect(group.promptTh).toBe(`Prompt ${group.orderIndex}`)
    expect(group.options.map((o) => o.optionKey)).toEqual(['a', 'b', 'c'])
    expect(group.options).toHaveLength(3)
  }
  // Each prompt exists once in the grouped model (never repeated per option).
  const promptValues = groups.map((g) => g.promptTh)
  expect(new Set(promptValues).size).toBe(6)
})

const copyValues = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).flatMap(copyValues)
  }
  return []
}

test('mission copy has Thai outcomes and no legacy module / Self-Check vocabulary', () => {
  const mission = thMessages.mission as unknown as Record<string, unknown>
  const challenge = thMessages.challenge as unknown as Record<string, unknown>
  const lesson = thMessages.lesson as unknown as Record<string, unknown>
  const outcomes = mission.outcomes as Record<string, string>
  expect(Object.keys(outcomes).sort()).toEqual(['fail', 'pass'])
  expect(outcomes.pass).not.toBe('pass')
  expect(outcomes.fail).not.toBe('fail')
  // The old badge/unlock promise is gone (chapters award XP only and the
  // post-test, not mission completion, opens the next chapter). Only the copy
  // VALUES are checked; stable message key names stay.
  const missionCopy = copyValues(mission).join('\n')
  const challengeCopy = copyValues(challenge).join('\n')
  const lessonCopy = copyValues(lesson).join('\n')
  expect(missionCopy).not.toMatch(/module/i)
  expect(missionCopy).not.toMatch(/self-check/i)
  expect(challengeCopy).not.toMatch(/module/i)
  expect(challengeCopy).not.toMatch(/self-check/i)
  expect(lessonCopy).not.toMatch(/module/i)
  for (const key of [
    'formLabel',
    'overviewHeading',
    'overviewIntro',
    'overviewStatusDone',
    'overviewStatusAvailable',
    'overviewStatusLocked',
    'overviewLink',
  ]) {
    expect(typeof mission[key], `mission.${key}`).toBe('string')
    expect(mission[key]).not.toContain('{')
  }
})

test('every learner surface exposes a Knowledge Mission link', () => {
  const modulePage = read('app/[locale]/course/[moduleKey]/page.tsx')
  expect(modulePage).toContain("pathname: '/course/[moduleKey]/mission'")
  expect(modulePage).toContain('data-ppg-chapter-mission')
  expect(modulePage).toContain("tM('overviewLink')")

  const courseMap = read('app/[locale]/course/page.tsx')
  expect(courseMap).toContain("pathname: '/course/[moduleKey]/mission'")
  expect(courseMap).toContain("t('missionLink')")

  const dashboard = read('app/[locale]/page.tsx')
  expect(dashboard).toContain("pathname: '/course/[moduleKey]/mission'")
  expect(dashboard).toContain('data-ppg-mission-link="true"')
  // the ONE primary CTA source marker survives.
  expect(dashboard.match(/data-ppg-cta="primary"/g)?.length).toBe(1)
})

test('mission page renders Thai state copy only, with no raw diagnostics or raw outcome', () => {
  const page = read('app/[locale]/course/[moduleKey]/mission/page.tsx')
  expect(page).toContain('MissionForm')
  expect(page).toContain('MissionHistory')
  expect(page).not.toContain('state.detail')
  expect(page).not.toContain('history.detail')
  expect(page).not.toContain('<td>{a.outcome}</td>')
  expect(page).not.toContain('{a.outcome}')
  // fieldset/legend lives in the MissionForm component.
  const form = read('components/MissionForm.tsx')
  expect(form).toContain('<fieldset')
  expect(form).toContain('<legend')
  expect(form).toContain('required')
  expect(form).toContain('name={`answer_${group.orderIndex}`}')
  expect(form).toContain('id={optionId}')
  expect(form).toContain('data-ppg-mission-form="mission"')
  expect(form).toContain('data-ppg-cta="primary"')
  expect(form).toContain('name="module_key"')
})
