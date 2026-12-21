/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { render, cleanup } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import { ArcadeHubSection } from '../../components/games/ArcadeHubSection'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const games = [
  {
    game_key: 'chapter-04-text-doctor',
    chapter_key: 'chapter-04',
    title_th: 'Text Doctor',
    description_th: 'Find the weak slide',
  },
]

const copy = {
  heading: 'Arcade',
  intro: 'Practice games',
  cta: 'Play',
}

function renderHub(gate: { status: string; consent?: boolean; submitted?: boolean; override?: boolean }, role: string | undefined) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <ArcadeHubSection gate={gate} role={role} games={games} copy={copy} />
    </NextIntlClientProvider>,
  )
}

test('unconsented learner sees no arcade hub links', () => {
  const { container } = renderHub({ status: 'ok', consent: false, submitted: false, override: false }, 'learner')
  expect(container.querySelector('[data-ppg-hub="games"]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-link]')).toBeNull()
})

test('consented learner with the Pre-Test still pending sees no arcade hub links', () => {
  const { container } = renderHub({ status: 'ok', consent: true, submitted: false, override: false }, 'learner')
  expect(container.querySelector('[data-ppg-hub="games"]')).toBeNull()
  expect(container.querySelector('[data-ppg-game-link]')).toBeNull()
})

test('unconsented learner never sees the hub even with a submitted Pre-Test or override', () => {
  for (const gate of [
    { status: 'ok', consent: false, submitted: true, override: false },
    { status: 'ok', consent: false, submitted: false, override: true },
    { status: 'ok', consent: false, submitted: true, override: true },
    { status: 'ok', submitted: true, override: true },
  ]) {
    const { container, unmount } = renderHub(gate, 'learner')
    expect(container.querySelector('[data-ppg-hub="games"]'), JSON.stringify(gate)).toBeNull()
    expect(container.querySelector('[data-ppg-game-link]'), JSON.stringify(gate)).toBeNull()
    unmount()
  }
})

test('closed/error gate read and staff roles never render the arcade hub', () => {
  for (const status of ['error', 'denied', 'unauthorized', 'not-configured']) {
    const { container, unmount } = renderHub({ status, consent: true, submitted: true, override: true }, 'learner')
    expect(container.querySelector('[data-ppg-hub="games"]'), status).toBeNull()
    unmount()
  }
  for (const role of ['teacher', 'admin', undefined]) {
    const { container, unmount } = renderHub({ status: 'ok', consent: true, submitted: true, override: true }, role)
    expect(container.querySelector('[data-ppg-hub="games"]'), String(role)).toBeNull()
    unmount()
  }
})

test('open gate for a learner renders the published-game catalog list with list semantics', () => {
  for (const gate of [
    { status: 'ok', consent: true, submitted: true },
    { status: 'ok', consent: true, override: true },
  ]) {
    const { container, unmount } = renderHub(gate, 'learner')
    const section = container.querySelector('[data-ppg-hub="games"]')
    expect(section).toBeTruthy()
    expect(section?.textContent).toContain('Arcade')
    expect(section?.textContent).toContain('Practice games')
    // The visual list-style:none keeps list semantics for assistive tech.
    const list = section?.querySelector('ul.ppg-game-list')
    expect(list?.getAttribute('role')).toBe('list')
    expect(list?.querySelectorAll('li')).toHaveLength(1)
    const link = container.querySelector('[data-ppg-game-link="chapter-04-text-doctor"]')
    expect(link).toBeTruthy()
    expect(link?.getAttribute('href')).toContain('/course/chapter-04/game')
    expect(link?.textContent).toContain('Text Doctor')
    expect(link?.textContent).toContain('Play')
    unmount()
  }
})

test('an open gate with no published games renders nothing (no empty section)', () => {
  const { container } = render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <ArcadeHubSection gate={{ status: 'ok', consent: true, submitted: true }} role="learner" games={[]} copy={copy} />
    </NextIntlClientProvider>,
  )
  expect(container.querySelector('[data-ppg-hub="games"]')).toBeNull()
})
