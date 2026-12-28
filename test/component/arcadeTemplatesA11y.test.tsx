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

import axe from 'axe-core'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, test } from 'vitest'

import { HotspotItem } from '../../components/games/HotspotItem'
import { StoryOrderItem } from '../../components/games/StoryOrderItem'
import type { GameItem, HotspotPayload } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const storyItem: GameItem = {
  order_index: 1,
  prompt_th: 'Order the six story moments',
  payload: {
    kind: 'story_order',
    scene_title_th: 'Six scene storyboard',
    slots: Array.from({ length: 6 }, (_, index) => ({
      key: `s${index + 1}`,
      label_th: `Scene step ${index + 1}`,
    })),
    cards: Array.from({ length: 6 }, (_, index) => ({
      key: `c${index + 1}`,
      text_th: `Story moment ${index + 1}`,
    })),
  },
}

function hotspotItem(surface: HotspotPayload['surface'] | 'canvas'): GameItem {
  return {
    order_index: 1,
    prompt_th: 'Pick the right command',
    payload: {
      kind: 'hotspot',
      surface: surface as HotspotPayload['surface'],
      headline_th: 'Choose the matching ribbon command',
      groups: [
        {
          key: 'insert',
          label_th: 'Insert tab',
          hotspots: [
            { key: 'pictures', label_th: 'Pictures' },
            { key: 'table', label_th: 'Table' },
            { key: 'chart', label_th: 'Chart' },
          ],
        },
        {
          key: 'home',
          label_th: 'Home tab',
          hotspots: [
            { key: 'layout', label_th: 'Layout' },
            { key: 'new_slide', label_th: 'New Slide' },
          ],
        },
      ],
    },
  }
}

async function expectAxeClean(container: HTMLElement, label: string) {
  const results = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    // jsdom has no layout engine, so axe cannot compute rendered contrast;
    // token contrast is asserted in test/unit/arcadeUiPolish.test.ts.
    rules: { 'color-contrast': { enabled: false } },
  })
  expect(
    results.violations.map((violation) => ({
      id: violation.id,
      nodes: violation.nodes.map((node) => node.target),
    })),
    label,
  ).toEqual([])
}

test('StoryOrderItem passes the axe WCAG A/AA rules in idle and selected states', async () => {
  const { container } = render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <StoryOrderItem
        item={storyItem}
        value={undefined}
        onChange={() => undefined}
        idPrefix="a11y-story"
      />
    </NextIntlClientProvider>,
  )
  await expectAxeClean(container, 'story_order idle')
  const card = container.querySelector<HTMLButtonElement>('[data-ppg-story-card]')!
  fireEvent.click(card)
  expect(card.getAttribute('aria-pressed')).toBe('true')
  await expectAxeClean(container, 'story_order selected')
})

test('HotspotItem passes axe WCAG A/AA rules on every interactive surface', async () => {
  for (const surface of ['ribbon', 'smartart', 'table', 'delivery', 'canvas'] as const) {
    const { container, unmount } = render(
      <NextIntlClientProvider locale="th" messages={thMessages}>
        <HotspotItem
          item={hotspotItem(surface)}
          value={undefined}
          onChange={() => undefined}
          idPrefix={`a11y-hotspot-${surface}`}
        />
      </NextIntlClientProvider>,
    )
    await expectAxeClean(container, `hotspot ${surface} idle`)
    const button = container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="table"]')!
    fireEvent.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    await expectAxeClean(container, `hotspot ${surface} selected`)
    unmount()
  }
})
