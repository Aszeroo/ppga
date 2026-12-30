/**
 * @vit-environment jsdom
 */
import { useState, type ReactNode } from 'react'
import { afterEach, expect, test } from 'vitest'

import { cleanup, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { HotspotItem } from '../../components/games/HotspotItem'
import type { GameItem, HotspotPayload } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const g = thMessages.games as unknown as Record<string, string>

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')
}

function wrap(node: ReactNode) {
  return <NextIntlClientProvider locale="th" messages={thMessages}>{node}</NextIntlClientProvider>
}

function hotspotItem(
  surface: HotspotPayload['surface'] | 'canvas' = 'ribbon',
  order = 1,
): GameItem {
  return {
    order_index: order,
    prompt_th: 'Pick the right command',
    payload: {
      kind: 'hotspot',
      surface: surface as HotspotPayload['surface'],
      headline_th: 'Insert tab and Home tab',
      groups: [
        {
          key: 'insert',
          label_th: 'Insert tab',
          hotspots: [
            { key: 'pictures', label_th: 'Pictures (image)' },
            { key: 'table', label_th: 'Table (grid)' },
          ],
        },
        {
          key: 'home',
          label_th: 'Home tab',
          hotspots: [
            { key: 'new_slide', label_th: 'New Slide' },
            { key: 'layout', label_th: 'Layout' },
          ],
        },
      ],
    },
  }
}

function HotspotHarness({
  item = hotspotItem('ribbon'),
  changes,
  initial = '',
}: {
  item?: GameItem
  changes: string[]
  initial?: string
}) {
  const [value, setValue] = useState(initial)
  return (
    <HotspotItem
      item={item}
      value={value || undefined}
      onChange={(next) => {
        changes.push(next)
        setValue(next)
      }}
      idPrefix="hotspot-1"
    />
  )
}

test('HotspotItem ribbon surface renders mock tabs, grouped commands and single-select behaviour', () => {
  const changes: string[] = []
  const { container } = render(wrap(<HotspotHarness changes={changes} />))

  const itemRoot = container.querySelector('[data-ppg-game-template="hotspot"]')
  expect(itemRoot?.getAttribute('data-ppg-hotspot-surface')).toBe('ribbon')
  const root = container.querySelector('[data-ppg-hotspot-root="true"]')
  expect(root?.getAttribute('role')).toBe('group')
  expect(root?.getAttribute('aria-label')).toBe(g.hotspotRibbonLabel)
  expect(root?.getAttribute('aria-describedby')).toBe('hotspot-1-hotspot-hint')
  expect(container.querySelector('[data-ppg-hotspot-headline="true"]')?.textContent).toBe(
    'Insert tab and Home tab',
  )
  expect(container.querySelector('[data-ppg-hotspot-surface-tag]')?.textContent).toBe(
    g.hotspotSurfaceRibbon,
  )
  expect(container.querySelector('.ppg-game-hotspot-hint')?.textContent).toBe(g.hotspotHint)
  expect(container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent).toBe(
    g.hotspotNoneSelected,
  )
  expect(container.querySelector('[data-ppg-hotspot-ribbon="true"]')).toBeTruthy()
  expect(container.querySelectorAll('.ppg-game-hotspot-ribbon-tab')).toHaveLength(2)
  expect(
    container.querySelector('[data-ppg-hotspot-group="insert"] .ppg-game-hotspot-ribbon-group-label')
      ?.textContent,
  ).toBe('Insert tab')

  const buttons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-ppg-hotspot]'),
  )
  expect(buttons).toHaveLength(4)
  expect(buttons.every((button) => button.type === 'button')).toBe(true)
  expect(buttons.every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(true)
  expect(buttons.every((button) => button.disabled === false)).toBe(true)
  expect(buttons.every((button) => button.querySelector('svg[data-ppg-hotspot-glyph]'))).toBe(true)
  expect(buttons.map((button) => button.textContent)).toEqual([
    'Pictures (image)',
    'Table (grid)',
    'New Slide',
    'Layout',
  ])
  const clear = container.querySelector<HTMLButtonElement>('[data-ppg-hotspot-clear]')!
  expect(clear.disabled).toBe(true)
  expect(clear.getAttribute('aria-label')).toBe(g.hotspotClearAria)
  expect(container.querySelector('[data-ppg-hotspot-live]')?.getAttribute('aria-live')).toBe(
    'polite',
  )

  const table = container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="table"]')!
  const layout = container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="layout"]')!

  // Selecting one hotspot marks it pressed, announces it and emits pick=<key>.
  fireEvent.click(table)
  expect(table.getAttribute('aria-pressed')).toBe('true')
  expect(table.getAttribute('data-ppg-hotspot-state')).toBe('selected')
  expect(table.querySelector('.ppg-game-hotspot-mark')).toBeTruthy()
  expect(table.getAttribute('data-ppg-hotspot-selected')).toBe('true')
  expect(table.getAttribute('data-ppg-hotspot-group')).toBe('insert')
  expect(container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent).toBe(
    fill(g.hotspotSelectedLabel, { label: 'Table (grid)' }),
  )
  expect(container.querySelector('[data-ppg-hotspot-live]')?.textContent).toBe(
    fill(g.hotspotSelected, { label: 'Table (grid)' }),
  )
  expect(changes).toEqual(['pick=table'])
  expect(clear.disabled).toBe(false)

  // Single-select: choosing another hotspot moves the pressed state.
  fireEvent.click(layout)
  expect(layout.getAttribute('aria-pressed')).toBe('true')
  expect(table.getAttribute('aria-pressed')).toBe('false')
  expect(changes).toEqual(['pick=table', 'pick=layout'])
  expect(container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent).toBe(
    fill(g.hotspotSelectedLabel, { label: 'Layout' }),
  )

  // Tapping the selected hotspot again clears it and emits an empty draft.
  fireEvent.click(layout)
  expect(layout.getAttribute('aria-pressed')).toBe('false')
  expect(changes).toEqual(['pick=table', 'pick=layout', ''])
  expect(container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent).toBe(
    g.hotspotNoneSelected,
  )
  expect(container.querySelector('[data-ppg-hotspot-live]')?.textContent).toBe(g.hotspotCleared)

  // The Clear button clears an active selection.
  fireEvent.click(table)
  expect(changes[changes.length - 1]).toBe('pick=table')
  fireEvent.click(clear)
  expect(changes[changes.length - 1]).toBe('')
  expect(table.getAttribute('aria-pressed')).toBe('false')
  expect(clear.disabled).toBe(true)
})

test('HotspotItem renders each interactive surface with its own skin and identical selection contract', () => {
  const surfaces = [
    {
      surface: 'ribbon',
      rootLabel: g.hotspotRibbonLabel,
      surfaceLabel: g.hotspotSurfaceRibbon,
      selector: '[data-ppg-hotspot-ribbon="true"]',
    },
    {
      surface: 'smartart',
      rootLabel: g.hotspotSmartartLabel,
      surfaceLabel: g.hotspotSurfaceSmartart,
      selector: '[data-ppg-hotspot-smartart="true"]',
    },
    {
      surface: 'table',
      rootLabel: g.hotspotTableLabel,
      surfaceLabel: g.hotspotSurfaceTable,
      selector: '[data-ppg-hotspot-table="true"]',
    },
    {
      surface: 'delivery',
      rootLabel: g.hotspotDeliveryLabel,
      surfaceLabel: g.hotspotSurfaceDelivery,
      selector: '[data-ppg-hotspot-delivery="true"]',
    },
  ] as const

  for (const entry of surfaces) {
    const changes: string[] = []
    const { container, unmount } = render(
      wrap(<HotspotHarness item={hotspotItem(entry.surface)} changes={changes} />),
    )
    expect(container.querySelector('[data-ppg-hotspot-surface]')?.getAttribute('data-ppg-hotspot-surface')).toBe(
      entry.surface,
    )
    expect(container.querySelector('[data-ppg-hotspot-root="true"]')?.getAttribute('aria-label')).toBe(
      entry.rootLabel,
    )
    expect(container.querySelector('[data-ppg-hotspot-surface-tag]')?.textContent).toBe(
      entry.surfaceLabel,
    )
    expect(container.querySelector(entry.selector)).toBeTruthy()
    const buttons = container.querySelectorAll<HTMLButtonElement>('[data-ppg-hotspot]')
    expect(buttons).toHaveLength(4)
    expect(container.querySelectorAll('[data-ppg-hotspot-group]').length).toBeGreaterThanOrEqual(2)
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="new_slide"]')!)
    expect(changes).toEqual(['pick=new_slide'])
    expect(
      container.querySelector('[data-ppg-hotspot="new_slide"]')?.getAttribute('aria-pressed'),
    ).toBe('true')
    unmount()
  }
})

test('HotspotItem table surface renders a toolbar and decorative mock table; smartart/delivery use card grids', () => {
  const table = render(wrap(<HotspotHarness item={hotspotItem('table')} changes={[]} />))
  expect(
    table.container.querySelector('[data-ppg-hotspot-table-toolbar]')?.getAttribute('role'),
  ).toBe('group')
  expect(table.container.querySelector('[data-ppg-hotspot-table-toolbar]')?.getAttribute('aria-label')).toBe(
    g.hotspotTableToolbarLabel,
  )
  const mock = table.container.querySelector('[data-ppg-hotspot-table-mock="true"]')
  expect(mock?.getAttribute('aria-hidden')).toBe('true')
  expect(mock?.querySelectorAll('.ppg-game-hotspot-table-row')).toHaveLength(4)
  expect(mock?.querySelectorAll('.ppg-game-hotspot-table-cell')).toHaveLength(12)
  expect(table.container.querySelectorAll('.ppg-game-hotspot-table-tool')).toHaveLength(4)
  // The mock table has no interactive children.
  expect(mock?.querySelector('button')).toBeNull()
  table.unmount()

  const smartart = render(wrap(<HotspotHarness item={hotspotItem('smartart')} changes={[]} />))
  expect(smartart.container.querySelectorAll('.ppg-game-hotspot-card--smartart')).toHaveLength(4)
  expect(
    smartart.container.querySelector('[data-ppg-hotspot-smartart="true"] ul[role="list"]'),
  ).toBeTruthy()
  expect(
    smartart.container.querySelector('[data-ppg-hotspot="table"] svg[data-ppg-hotspot-glyph="table"]'),
  ).toBeTruthy()
  smartart.unmount()

  const delivery = render(wrap(<HotspotHarness item={hotspotItem('delivery')} changes={[]} />))
  expect(delivery.container.querySelectorAll('.ppg-game-hotspot-event-card')).toHaveLength(4)
  delivery.unmount()
})

test('HotspotItem falls back to a grouped card grid for an unknown surface', () => {
  const changes: string[] = []
  const { container } = render(
    wrap(<HotspotHarness item={hotspotItem('canvas')} changes={changes} />),
  )
  expect(container.querySelector('[data-ppg-hotspot-fallback="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-hotspot-surface]')?.getAttribute('data-ppg-hotspot-surface')).toBe(
    'fallback',
  )
  expect(container.querySelector('[data-ppg-hotspot-root="true"]')?.getAttribute('aria-label')).toBe(
    g.hotspotFallbackLabel,
  )
  expect(container.querySelector('[data-ppg-hotspot-surface-tag]')?.textContent).toBe(
    g.hotspotSurfaceFallback,
  )
  const buttons = container.querySelectorAll<HTMLButtonElement>('[data-ppg-hotspot]')
  expect(buttons).toHaveLength(4)
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="pictures"]')!)
  expect(changes).toEqual(['pick=pictures'])
  expect(container.querySelector('[data-ppg-hotspot="pictures"]')?.getAttribute('aria-pressed')).toBe(
    'true',
  )
})

test('HotspotItem reads an initial selection, disables controls when submitting and guards malformed payloads', () => {
  const changes: string[] = []
  const { container, unmount } = render(
    wrap(<HotspotHarness changes={changes} initial="pick=layout" />),
  )
  const layout = container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="layout"]')!
  expect(layout.getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent).toBe(
    fill(g.hotspotSelectedLabel, { label: 'Layout' }),
  )
  expect(
    container.querySelector<HTMLButtonElement>('[data-ppg-hotspot-clear]')?.disabled,
  ).toBe(false)
  // An unknown stored pick is ignored, not leaked.
  unmount()
  const unknownStored = render(
    wrap(<HotspotHarness changes={[]} initial="pick=missing" />),
  )
  expect(
    Array.from(unknownStored.container.querySelectorAll('[data-ppg-hotspot]')).every(
      (button) => button.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(
    unknownStored.container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent,
  ).toBe(g.hotspotNoneSelected)
  unknownStored.unmount()

  const disabled = render(
    wrap(
      <HotspotItem
        item={hotspotItem('ribbon')}
        value="pick=table"
        onChange={() => undefined}
        disabled
        idPrefix="hotspot-off"
      />,
    ),
  )
  const buttons = Array.from(disabled.container.querySelectorAll<HTMLButtonElement>('button'))
  expect(buttons.length).toBeGreaterThan(0)
  expect(buttons.every((button) => button.disabled)).toBe(true)
  disabled.unmount()

  const bad = render(
    wrap(
      <HotspotItem
        item={{ order_index: 1, prompt_th: 'Broken', payload: { kind: 'hotspot' } as never }}
        value={undefined}
        onChange={() => undefined}
        idPrefix="hotspot-bad"
      />,
    ),
  )
  expect(bad.container.querySelector('[role="alert"]')?.textContent).toBe(g.itemUnavailable)
})

test('HotspotItem syncs selection when the parent replaces the value externally', () => {
  const view = render(
    wrap(
      <HotspotItem
        item={hotspotItem('ribbon')}
        value="pick=layout"
        onChange={() => undefined}
        idPrefix="hotspot-sync"
      />,
    ),
  )
  const layout = () => view.container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="layout"]')!
  const table = () => view.container.querySelector<HTMLButtonElement>('[data-ppg-hotspot="table"]')!
  expect(layout().getAttribute('aria-pressed')).toBe('true')

  // Arcade Rush timeout placeholder is not a valid hotspot key: clear pick.
  view.rerender(
    wrap(
      <HotspotItem
        item={hotspotItem('ribbon')}
        value="pick=__wrong"
        onChange={() => undefined}
        disabled
        idPrefix="hotspot-sync"
      />,
    ),
  )
  expect(
    Array.from(view.container.querySelectorAll('[data-ppg-hotspot]')).every(
      (button) => button.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(view.container.querySelector('[data-ppg-hotspot-status="true"]')?.textContent).toBe(
    g.hotspotNoneSelected,
  )
  expect(view.container.querySelector<HTMLButtonElement>('[data-ppg-hotspot-clear]')?.disabled).toBe(true)

  // An external clear then a real external pick both reflect in the surface.
  view.rerender(
    wrap(
      <HotspotItem
        item={hotspotItem('ribbon')}
        value={undefined}
        onChange={() => undefined}
        idPrefix="hotspot-sync"
      />,
    ),
  )
  expect(layout().getAttribute('aria-pressed')).toBe('false')
  view.rerender(
    wrap(
      <HotspotItem
        item={hotspotItem('ribbon')}
        value="pick=table"
        onChange={() => undefined}
        idPrefix="hotspot-sync"
      />,
    ),
  )
  expect(table().getAttribute('aria-pressed')).toBe('true')
  expect(layout().getAttribute('aria-pressed')).toBe('false')
})

