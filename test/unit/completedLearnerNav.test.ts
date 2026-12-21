import { test, expect } from 'vitest'
import fs from 'node:fs'

/**
 * LEARN-05 static guards (no DB): a completed learner reaches the Final Test,
 * Survey and Pre-Test receipt from stable server-rendered links on the
 * dashboard, profile and course map, the Final Test card itself is a link,
 * and the added Thai copy exists. Routes keep enforcing their own gates — the
 * links never fake an unlock.
 */
const read = (file: string) => fs.readFileSync(file, 'utf8')
const messages = JSON.parse(read('messages/th.json')) as {
  home: { loop: Record<string, string> }
  profile: Record<string, string>
  course: { finalTest: Record<string, string> }
  lessonPlayer: { readClaim: Record<string, string> }
}

test('completed learner dashboard keeps the final links and adds the Pre-Test receipt', () => {
  const home = read('app/[locale]/page.tsx')
  expect(home).toContain('data-ppg-hub="final-links"')
  expect(home).toContain('data-ppg-pretest-link="true"')
  expect(home).toContain('data-ppg-final-test-link="true"')
  expect(home).toContain('data-ppg-survey-link="true"')
  expect(home).toContain('href="/pre-test"')
  expect(home).toContain('href="/post-test"')
  expect(home).toContain('href="/survey"')
  // Links exist once the gate is open (the completed learner's state) and
  // never replace the SINGLE primary CTA source marker.
  expect(home).toContain('gate.submitted || gate.override')
  expect(home.match(/data-ppg-cta="primary"/g)?.length).toBe(1)
  // No fabricated primary CTA is added for the done state.
  expect(home).not.toContain('data-ppg-cta="completed"')
})

test('profile learner documents expose Final Test, Survey and Pre-Test receipt links', () => {
  const profile = read('app/[locale]/profile/page.tsx')
  expect(profile).toContain('data-ppg-profile-documents="true"')
  expect(profile).toContain("row.role === 'learner'")
  expect(profile).toContain('href="/pre-test"')
  expect(profile).toContain('href="/post-test"')
  expect(profile).toContain('href="/survey"')
  expect(profile).toContain('data-ppg-pretest-link="true"')
  expect(profile).toContain('data-ppg-final-test-link="true"')
  expect(profile).toContain('data-ppg-survey-link="true"')
})

test('course map Final Test card is itself a link and keeps the receipt links', () => {
  const course = read('app/[locale]/course/page.tsx')
  // The card carries the /post-test href on its own Link element.
  expect(course).toMatch(/<Link[\s\S]{0,220}className="ppg-work-card"[\s\S]{0,160}href="\/post-test"/)
  expect(course).toContain('data-ppg-final-test-state={finalTest ?')
  expect(course).toContain('data-ppg-final-test-link="true"')
  expect(course).toContain('data-ppg-survey-link="true"')
  expect(course).toContain('data-ppg-pretest-link="true"')
  expect(course).toContain('href="/pre-test"')
  expect(course).toContain('href="/survey"')
  // The card no longer nests an anchor inside an anchor: only one /post-test
  // link remains in the close section, on the card itself.
  expect(course.match(/href="\/post-test"/g)?.length).toBe(1)
})

test('new Thai copy keys exist and are non-empty (Thai-only bundle)', () => {
  for (const key of ['pretestLink', 'finalTestLink', 'surveyLink', 'finalLinksLabel']) {
    expect(messages.home.loop[key]?.length, `home.loop.${key}`).toBeGreaterThan(0)
  }
  for (const key of ['documentsLabel', 'documentsPretest', 'documentsFinalTest', 'documentsSurvey']) {
    expect(messages.profile[key]?.length, `profile.${key}`).toBeGreaterThan(0)
  }
  expect(messages.course.finalTest.pretestLink?.length).toBeGreaterThan(0)
  expect(messages.lessonPlayer.readClaim.closed?.length).toBeGreaterThan(0)
  // no raw ASCII key paths leaked into visible copy.
  for (const value of [
    messages.home.loop.pretestLink,
    messages.profile.documentsLabel,
    messages.profile.documentsPretest,
    messages.profile.documentsFinalTest,
    messages.profile.documentsSurvey,
    messages.course.finalTest.pretestLink,
    messages.lessonPlayer.readClaim.closed,
  ]) {
    expect(value).not.toMatch(/(?:home|profile|course|lessonPlayer)\.[a-z.]+/)
  }
})
