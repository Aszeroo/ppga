/**
 * @vit-environment jsdom
 */
import { useState, type ReactNode } from 'react'
import { test, expect, afterEach, vi } from 'vitest'

import { render, cleanup, fireEvent, act } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { ChartLabItem } from '../../components/games/ChartLabItem'
import { SlideClinicItem } from '../../components/games/SlideClinicItem'
import { StageCueItem } from '../../components/games/StageCueItem'
import type { GameItem } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const tGames = thMessages.games as unknown as Record<string, unknown> & {
  itemUnavailable: string
  mockSlideLabel: string
  selectionCleared: string
  slideToolboxLabel: string
  slideZonesLabel: string
  slideToolHint: string
  slideZoneDropHint: string
  slideZoneClearHint: string
  slideZonePlaceHint: string
  slideZoneReplaceHint: string
  slideZoneAria: string
  slideZoneAssignedAria: string
  slideZonePlaceAria: string
  slideZoneReplaceAria: string
  slideToolAria: string
  slideToolSelected: string
  slideAssigned: string
  slideCleared: string
  chartTypeLabel: string
  chartTypeAria: string
  chartElementsLabel: string
  chartDataLabel: string
  chartLabelCol: string
  chartValueCol: string
  chartPreviewAria: string
  chartPreviewEmpty: string
  chartPreviewRegionLabel: string
  chartTypeSelected: string
  chartTypeCleared: string
  chartElementOn: string
  chartElementOff: string
  chartElementsNone: string
  stagePreviewLabel: string
  stagePreviewHint: string
  stageTimelineLabel: string
  stageCuePaletteLabel: string
  stageCueHint: string
  stageSlotEmpty: string
  stageSlotDropHint: string
  stageSlotClearHint: string
  stageSlotPlaceHint: string
  stageSlotReplaceHint: string
  stageSlotAria: string
  stageSlotAssignedAria: string
  stageSlotPlaceAria: string
  stageSlotReplaceAria: string
  stageCueAria: string
  stageCueSelected: string
  stageCueAssigned: string
  stageCueCleared: string
  stagePlayPreview: string
  stagePlayAgain: string
  stagePlaying: string
  stagePlayHint: string
  stagePlayStep: string
  stagePlayDone: string
  stageEffect: Record<string, string>
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')
}

function wrap(node: ReactNode) {
  return <NextIntlClientProvider locale="th" messages={thMessages}>{node}</NextIntlClientProvider>
}

const slideItem: GameItem = {
  order_index: 3,
  prompt_th: 'Fix both zones on this slide',
  payload: {
    kind: 'slide_clinic',
    slide: {
      title_th: 'Inserting a slide',
      lines: ['First bullet text', 'Second bullet text', 'Third bullet text'],
    },
    zones: [
      { key: 'z1', label_th: 'Overflowing text' },
      { key: 'z2', label_th: 'Step order' },
    ],
    tools: [
      { key: 'a', label_th: 'Bullets' },
      { key: 'b', label_th: 'Shrink text' },
      { key: 'c', label_th: 'Font size' },
      { key: 'd', label_th: 'Numbering' },
      { key: 'e', label_th: 'Keep overflow' },
    ],
  },
}

const chartItem: GameItem = {
  order_index: 2,
  prompt_th: 'Pick the chart and elements',
  payload: {
    kind: 'chart_lab',
    story_th: 'Visitors grew steadily over six months',
    title_th: 'Visitors per month',
    axis_x_th: 'Month',
    axis_y_th: 'Visits',
    legend_th: 'Visitors',
    data: {
      labels: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
      values: [120, 180, 260, 310, 420, 540],
    },
    chartOptions: [
      { key: 'pie', label_th: 'Pie chart' },
      { key: 'column', label_th: 'Column chart' },
      { key: 'line', label_th: 'Line chart' },
      { key: 'scatter', label_th: 'Scatter plot' },
    ],
    elementOptions: [
      { key: 'title', label_th: 'Chart title' },
      { key: 'legend', label_th: 'Legend' },
      { key: 'data_labels', label_th: 'Data labels' },
      { key: 'axis_titles', label_th: 'Axis titles' },
    ],
  },
}

const stageItem: GameItem = {
  order_index: 1,
  prompt_th: 'Place the cue cards on the timeline',
  payload: {
    kind: 'stage_cue',
    scene: {
      title_th: 'Team introduction',
      objects: [
        { key: 'obj1', label_th: 'Team photo' },
        { key: 'obj2', label_th: 'Title card' },
        { key: 'obj3', label_th: 'Credits' },
      ],
    },
    slots: [
      { key: 's1', label_th: 'Start: photo appears', object_key: 'obj1' },
      { key: 's2', label_th: 'Middle: title catches the eye', object_key: 'obj2' },
      { key: 's3', label_th: 'End: credits leave', object_key: 'obj3' },
    ],
    cueOptions: [
      { key: 'fade_in', label_th: 'Fade entrance', effect: 'fade' },
      { key: 'slide_in', label_th: 'Wipe entrance', effect: 'slide' },
      { key: 'pulse', label_th: 'Pulse emphasis', effect: 'pulse' },
      { key: 'exit_zoom', label_th: 'Zoom exit', effect: 'exit' },
      { key: 'pop_in', label_th: 'Pop entrance', effect: 'pop' },
    ],
  },
}

function SlideHarness({
  changes,
  initial = '',
}: {
  changes: string[]
  initial?: string
}) {
  const [value, setValue] = useState(initial)
  return (
    <SlideClinicItem
      item={slideItem}
      value={value || undefined}
      onChange={(next) => {
        changes.push(next)
        setValue(next)
      }}
      idPrefix="slide-3"
    />
  )
}

function ChartHarness({ changes }: { changes: string[] }) {
  const [value, setValue] = useState('')
  return (
    <ChartLabItem
      item={chartItem}
      value={value || undefined}
      onChange={(next) => {
        changes.push(next)
        setValue(next)
      }}
      idPrefix="chart-2"
    />
  )
}

function StageHarness({ changes }: { changes: string[] }) {
  const [value, setValue] = useState('')
  return (
    <StageCueItem
      item={stageItem}
      value={value || undefined}
      onChange={(next) => {
        changes.push(next)
        setValue(next)
      }}
      idPrefix="stage-1"
    />
  )
}

test('SlideClinicItem renders the mock slide, selects a tool, assigns zones, emits the canonical answer and clears', () => {
  const changes: string[] = []
  const { container, getByRole } = render(wrap(<SlideHarness changes={changes} />))

  const frame = container.querySelector('[data-ppg-slide-frame]')
  expect(frame?.getAttribute('role')).toBe('group')
  expect(frame?.getAttribute('aria-label')).toBe(tGames.mockSlideLabel)
  expect(frame?.textContent).toContain('Inserting a slide')
  expect(frame?.textContent).toContain('First bullet text')
  expect(container.querySelector('[data-ppg-slide-toolbox]')?.getAttribute('aria-label')).toBe(
    tGames.slideToolboxLabel,
  )
  expect(container.querySelector('[data-ppg-slide-zones]')?.getAttribute('aria-label')).toBe(
    tGames.slideZonesLabel,
  )
  expect(container.textContent).toContain(tGames.slideToolHint)

  const zones = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-slide-zone]'))
  expect(zones).toHaveLength(2)
  expect(zones.every((zone) => zone.getAttribute('data-ppg-zone-state') === 'empty')).toBe(true)
  expect(zones[0].textContent).toContain('Overflowing text')
  expect(zones[0].textContent).toContain(tGames.slideZoneDropHint)
  expect(zones[0].getAttribute('aria-label')).toBe(
    fill(tGames.slideZoneAria, { zone: 'Overflowing text' }),
  )

  const tools = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-slide-tool]'))
  expect(tools).toHaveLength(5)
  expect(tools.every((tool) => tool.getAttribute('aria-pressed') === 'false')).toBe(true)
  expect(tools.every((tool) => tool.getAttribute('draggable') === 'true')).toBe(true)
  const ids = tools.map((tool) => tool.id)
  expect(new Set(ids).size).toBe(ids.length)
  const labels = tools.map((tool) => tool.getAttribute('aria-label'))
  expect(new Set(labels).size).toBe(labels.length)
  expect(container.querySelector('[data-ppg-slide-live]')?.getAttribute('aria-live')).toBe('polite')

  const toolB = getByRole('button', {
    name: fill(tGames.slideToolAria, { tool: 'Shrink text' }),
  }) as HTMLButtonElement
  fireEvent.click(toolB)
  expect(toolB.getAttribute('aria-pressed')).toBe('true')
  expect(toolB.querySelector('.ppg-game-slide-tool-mark')).toBeTruthy()
  expect(container.querySelector('[data-ppg-slide-live]')?.textContent).toBe(
    fill(tGames.slideToolSelected, { tool: 'Shrink text' }),
  )
  // With a tool selected, empty zones say tap to place the selected tool.
  expect(zones[0].getAttribute('aria-label')).toBe(
    fill(tGames.slideZonePlaceAria, { zone: 'Overflowing text', tool: 'Shrink text' }),
  )
  expect(zones[0].textContent).toContain(
    fill(tGames.slideZonePlaceHint, { tool: 'Shrink text' }),
  )
  expect(zones[0].textContent).not.toContain(tGames.slideZoneDropHint)

  // Tapping the selected tool again toggles it off; no selection means the generic drop hint.
  fireEvent.click(toolB)
  expect(toolB.getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[data-ppg-slide-live]')?.textContent).toBe(
    tGames.selectionCleared,
  )
  expect(zones[0].getAttribute('aria-label')).toBe(
    fill(tGames.slideZoneAria, { zone: 'Overflowing text' }),
  )
  expect(zones[0].textContent).toContain(tGames.slideZoneDropHint)

  fireEvent.click(toolB)
  fireEvent.click(zones[0])
  expect(zones[0].getAttribute('data-ppg-zone-state')).toBe('assigned')
  expect(zones[0].getAttribute('data-ppg-slide-zone')).toBe('z1')
  expect(zones[0].querySelector('[data-ppg-zone-chip="b"]')?.textContent).toContain('Shrink text')
  expect(zones[0].textContent).toContain(tGames.slideZoneClearHint)
  expect(zones[0].getAttribute('aria-label')).toBe(
    fill(tGames.slideZoneAssignedAria, { zone: 'Overflowing text', tool: 'Shrink text' }),
  )
  expect(toolB.getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[data-ppg-slide-live]')?.textContent).toBe(
    fill(tGames.slideAssigned, { tool: 'Shrink text', zone: 'Overflowing text' }),
  )
  // A single zone assignment emits the canonical partial draft, not a full answer.
  expect(changes).toEqual(['z1=b'])

  // Selecting a tool while a zone is assigned switches its hint/aria to replace.
  fireEvent.click(toolB)
  expect(zones[0].getAttribute('aria-label')).toBe(
    fill(tGames.slideZoneReplaceAria, {
      zone: 'Overflowing text',
      tool: 'Shrink text',
      next: 'Shrink text',
    }),
  )
  expect(zones[0].textContent).toContain(
    fill(tGames.slideZoneReplaceHint, { tool: 'Shrink text' }),
  )
  expect(zones[0].textContent).not.toContain(tGames.slideZoneClearHint)
  expect(changes).toEqual(['z1=b'])
  fireEvent.click(toolB)

  fireEvent.click(
    getByRole('button', { name: fill(tGames.slideToolAria, { tool: 'Numbering' }) }),
  )
  fireEvent.click(zones[1])
  expect(changes).toEqual(['z1=b', 'z1=b|z2=d'])
  expect(container.querySelector('[data-ppg-slide-live]')?.textContent).toBe(
    fill(tGames.slideAssigned, { tool: 'Numbering', zone: 'Step order' }),
  )

  // Tapping an assigned zone with no tool selected clears it and emits the partial draft.
  fireEvent.click(zones[0])
  expect(changes).toEqual(['z1=b', 'z1=b|z2=d', 'z2=d'])
  expect(zones[0].getAttribute('data-ppg-zone-state')).toBe('empty')
  expect(zones[0].querySelector('[data-ppg-zone-chip]')).toBeNull()
  expect(container.querySelector('[data-ppg-slide-live]')?.textContent).toBe(
    fill(tGames.slideCleared, { zone: 'Overflowing text' }),
  )
  // Clearing the last assignment emits an empty string.
  fireEvent.click(zones[1])
  expect(changes).toEqual(['z1=b', 'z1=b|z2=d', 'z2=d', ''])
  expect(zones[1].getAttribute('data-ppg-zone-state')).toBe('empty')
})

test('SlideClinicItem supports HTML5 drag-and-drop with drag-over feedback', () => {
  const changes: string[] = []
  const { container } = render(wrap(<SlideHarness changes={changes} />))
  const toolD = container.querySelector<HTMLButtonElement>('[data-ppg-slide-tool="d"]')!
  const zone1 = container.querySelector<HTMLButtonElement>('[data-ppg-slide-zone="z1"]')!
  const zone2 = container.querySelector<HTMLButtonElement>('[data-ppg-slide-zone="z2"]')!

  fireEvent.dragStart(toolD)
  expect(toolD.getAttribute('aria-pressed')).toBe('true')
  fireEvent.dragOver(zone1)
  expect(zone1.getAttribute('data-ppg-zone-dragover')).toBe('true')
  fireEvent.dragLeave(zone1)
  expect(zone1.getAttribute('data-ppg-zone-dragover')).toBeNull()
  fireEvent.dragOver(zone1)
  fireEvent.drop(zone1)
  expect(zone1.getAttribute('data-ppg-zone-dragover')).toBeNull()
  expect(zone1.getAttribute('data-ppg-zone-state')).toBe('assigned')
  expect(zone1.textContent).toContain('Numbering')
  expect(toolD.getAttribute('aria-pressed')).toBe('false')

  fireEvent.dragStart(
    container.querySelector<HTMLButtonElement>('[data-ppg-slide-tool="b"]')!,
  )
  fireEvent.dragOver(zone2)
  fireEvent.drop(zone2)
  expect(zone2.textContent).toContain('Shrink text')
  expect(changes).toEqual(['z1=d', 'z1=d|z2=b'])
})

test('SlideClinicItem works from an existing answer, disables controls when submitting and falls back on malformed payloads', () => {
  const changes: string[] = []
  const { container, unmount } = render(
    wrap(<SlideHarness changes={changes} initial="z1=b|z2=d" />),
  )
  const zone1 = container.querySelector<HTMLButtonElement>('[data-ppg-slide-zone="z1"]')!
  const zone2 = container.querySelector<HTMLButtonElement>('[data-ppg-slide-zone="z2"]')!
  expect(zone1.textContent).toContain('Shrink text')
  expect(zone2.textContent).toContain('Numbering')
  // Clearing keeps the local partial state and emits the partial draft.
  fireEvent.click(zone1)
  expect(zone1.getAttribute('data-ppg-zone-state')).toBe('empty')
  expect(zone2.textContent).toContain('Numbering')
  expect(changes).toEqual(['z2=d'])
  // Replacing a zone tool re-emits the canonical answer in zone order.
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-slide-tool="e"]')!)
  fireEvent.click(zone1)
  expect(changes).toEqual(['z2=d', 'z1=e|z2=d'])
  // Clearing the remaining zone emits a partial draft, then the final clear is ''.
  fireEvent.click(zone1)
  fireEvent.click(zone2)
  expect(changes).toEqual(['z2=d', 'z1=e|z2=d', 'z2=d', ''])
  unmount()

  const disabled = render(
    wrap(
      <SlideClinicItem
        item={slideItem}
        value={undefined}
        onChange={() => undefined}
        disabled
        idPrefix="slide-off"
      />,
    ),
  )
  const buttons = Array.from(disabled.container.querySelectorAll<HTMLButtonElement>('button'))
  expect(buttons.length).toBeGreaterThan(0)
  expect(buttons.every((button) => button.disabled)).toBe(true)
  expect(
    Array.from(disabled.container.querySelectorAll('[data-ppg-slide-tool]')).every(
      (tool) => tool.getAttribute('draggable') === 'false',
    ),
  ).toBe(true)
  disabled.unmount()

  const bad = render(
    wrap(
      <SlideClinicItem
        item={{ order_index: 1, prompt_th: 'Broken', payload: {} as never }}
        value={undefined}
        onChange={() => undefined}
        idPrefix="slide-bad"
      />,
    ),
  )
  expect(bad.container.querySelector('[role="alert"]')?.textContent).toBe(tGames.itemUnavailable)
})

test('ChartLabItem renders the story, data table and empty preview, then emits canonical chart answers as types and elements change', () => {
  const changes: string[] = []
  const { container, getByRole } = render(wrap(<ChartHarness changes={changes} />))

  expect(container.querySelector('[data-ppg-chart-story]')?.textContent).toBe(
    'Visitors grew steadily over six months',
  )
  const table = container.querySelector('[data-ppg-chart-table]')
  expect(table?.textContent).toContain(tGames.chartDataLabel)
  expect(table?.textContent).toContain(tGames.chartLabelCol)
  expect(table?.textContent).toContain(tGames.chartValueCol)
  expect(table?.querySelectorAll('tbody tr')).toHaveLength(6)
  expect(table?.textContent).toContain('M1')
  expect(table?.textContent).toContain('540')
  expect(
    container.querySelector('[data-ppg-chart-picker]')?.getAttribute('aria-label'),
  ).toBe(tGames.chartTypeLabel)
  expect(
    container.querySelector('[data-ppg-chart-elements]')?.getAttribute('aria-label'),
  ).toBe(tGames.chartElementsLabel)

  const typeButtons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-ppg-chart-type]'),
  )
  expect(typeButtons).toHaveLength(4)
  expect(typeButtons.every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(true)
  expect(typeButtons.every((button) => button.querySelector('svg.ppg-game-chart-type-icon'))).toBe(
    true,
  )
  const elementButtons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-ppg-chart-element]'),
  )
  expect(elementButtons).toHaveLength(4)
  expect(elementButtons.every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(
    true,
  )

  // Empty preview is an accessible img with the placeholder copy inside a
  // focusable, named scroll region (the horizontal-scroll wrapper must be
  // keyboard reachable on narrow phones).
  const previewRegion = getByRole('region', { name: tGames.chartPreviewRegionLabel })
  expect(previewRegion.getAttribute('data-ppg-chart-preview-wrap')).toBe('true')
  expect(previewRegion.getAttribute('tabindex')).toBe('0')
  expect(previewRegion.querySelector('[data-ppg-chart-preview]')).toBeTruthy()
  const emptyPreview = getByRole('img', { name: tGames.chartPreviewEmpty })
  expect(emptyPreview.getAttribute('data-ppg-chart-preview-type')).toBe('none')
  expect(container.querySelector('[data-ppg-chart-bar]')).toBeNull()

  // Toggling an element before choosing a chart emits a draft with an empty type.
  fireEvent.click(elementButtons[0])
  expect(elementButtons[0].getAttribute('aria-pressed')).toBe('true')
  expect(changes).toEqual(['type=|elements=title'])
  fireEvent.click(elementButtons[0])
  expect(elementButtons[0].getAttribute('aria-pressed')).toBe('false')
  expect(changes).toEqual(['type=|elements=title', 'type=|elements='])

  const lineButton = getByRole('button', {
    name: fill(tGames.chartTypeAria, { type: 'Line chart' }),
  }) as HTMLButtonElement
  const columnButton = getByRole('button', {
    name: fill(tGames.chartTypeAria, { type: 'Column chart' }),
  }) as HTMLButtonElement
  const pieButton = getByRole('button', {
    name: fill(tGames.chartTypeAria, { type: 'Pie chart' }),
  }) as HTMLButtonElement
  const scatterButton = getByRole('button', {
    name: fill(tGames.chartTypeAria, { type: 'Scatter plot' }),
  }) as HTMLButtonElement

  fireEvent.click(lineButton)
  expect(lineButton.getAttribute('aria-pressed')).toBe('true')
  expect(columnButton.getAttribute('aria-pressed')).toBe('false')
  expect(changes).toEqual(['type=|elements=title', 'type=|elements=', 'type=line|elements='])
  expect(
    container.querySelector('[data-ppg-chart-preview]')?.getAttribute('data-ppg-chart-preview-type'),
  ).toBe('line')
  expect(
    getByRole('img', { name: fill(tGames.chartPreviewAria, { type: 'Line chart' }) }),
  ).toBeTruthy()
  expect(container.querySelector('.ppg-game-chart-line')).toBeTruthy()
  expect(container.querySelectorAll('.ppg-game-chart-point')).toHaveLength(6)
  expect(container.querySelector('[data-ppg-chart-el="title"]')).toBeNull()
  expect(container.querySelector('[data-ppg-chart-el="legend"]')).toBeNull()
  expect(container.querySelector('[data-ppg-chart-el="axis_titles"]')).toBeNull()
  expect(container.querySelector('[data-ppg-chart-el="data_labels"]')).toBeNull()
  expect(container.querySelector('[data-ppg-chart-live]')?.textContent).toBe(
    fill(tGames.chartTypeSelected, { type: 'Line chart' }),
  )

  const toggle = (key: string) =>
    container.querySelector<HTMLButtonElement>(`[data-ppg-chart-element="${key}"]`)!
  fireEvent.click(toggle('title'))
  expect(changes[3]).toBe('type=line|elements=title')
  expect(toggle('title').getAttribute('aria-pressed')).toBe('true')
  // The preview title uses the payload's Thai preview label, not the chart-type name.
  expect(container.querySelector('[data-ppg-chart-el="title"]')?.textContent).toBe(
    'Visitors per month',
  )
  expect(container.querySelector('[data-ppg-chart-live]')?.textContent).toBe(
    fill(tGames.chartElementOn, { element: 'Chart title' }),
  )
  fireEvent.click(toggle('axis_titles'))
  expect(changes[4]).toBe('type=line|elements=axis_titles+title')
  expect(container.querySelector('[data-ppg-chart-el="axis_titles"]')?.textContent).toContain('Month')
  expect(container.querySelector('[data-ppg-chart-el="axis_titles"]')?.textContent).toContain('Visits')
  fireEvent.click(toggle('data_labels'))
  expect(changes[5]).toBe('type=line|elements=axis_titles+data_labels+title')
  expect(container.querySelectorAll('[data-ppg-chart-el="data_labels"]').length).toBeGreaterThan(0)
  fireEvent.click(toggle('legend'))
  expect(changes[6]).toBe('type=line|elements=axis_titles+data_labels+legend+title')
  expect(container.querySelector('[data-ppg-chart-el="legend"]')?.textContent).toContain(
    'Visitors',
  )
  fireEvent.click(toggle('data_labels'))
  expect(changes[7]).toBe('type=line|elements=axis_titles+legend+title')
  expect(toggle('data_labels').getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[data-ppg-chart-live]')?.textContent).toBe(
    fill(tGames.chartElementOff, { element: 'Data labels' }),
  )
  expect(container.querySelector('[data-ppg-chart-el="data_labels"]')).toBeNull()

  // Switching chart type keeps the selected elements and swaps the animated preview.
  fireEvent.click(columnButton)
  expect(changes[8]).toBe('type=column|elements=axis_titles+legend+title')
  expect(container.querySelectorAll('[data-ppg-chart-bar]')).toHaveLength(6)
  expect(container.querySelector('.ppg-game-chart-line')).toBeNull()
  expect(columnButton.querySelector('.ppg-game-chart-type-mark')).toBeTruthy()

  // Pie hides axis titles, clears them from the answer and disables their toggle.
  fireEvent.click(pieButton)
  expect(changes[9]).toBe('type=pie|elements=legend+title')
  expect(container.querySelectorAll('[data-ppg-chart-pie-slice]')).toHaveLength(6)
  expect(container.querySelector('[data-ppg-chart-bar]')).toBeNull()
  expect(container.querySelector('[data-ppg-chart-el="axis_titles"]')).toBeNull()
  expect(toggle('axis_titles').disabled).toBe(true)
  expect(toggle('axis_titles').getAttribute('aria-pressed')).toBe('false')
  // Pie legend shows the payload legend label and lists the category labels.
  const pieLegend = container.querySelector('[data-ppg-chart-el="legend"]')
  expect(pieLegend?.textContent).toContain('Visitors')
  expect(pieLegend?.textContent).toContain('M1')

  fireEvent.click(scatterButton)
  expect(changes[10]).toBe('type=scatter|elements=legend+title')
  expect(container.querySelectorAll('[data-ppg-chart-point]')).toHaveLength(6)
  expect(container.querySelector('[data-ppg-chart-bar]')).toBeNull()
  expect(toggle('axis_titles').disabled).toBe(false)

  // Clicking the selected chart type toggles it off and emits a draft (type '').
  fireEvent.click(scatterButton)
  expect(changes[11]).toBe('type=|elements=legend+title')
  expect(scatterButton.getAttribute('aria-pressed')).toBe('false')
  expect(
    container.querySelector('[data-ppg-chart-preview]')?.getAttribute('data-ppg-chart-preview-type'),
  ).toBe('none')
  expect(container.querySelector('[data-ppg-chart-live]')?.textContent).toBe(tGames.chartTypeCleared)
  expect(getByRole('img', { name: tGames.chartPreviewEmpty })).toBeTruthy()

  // Re-selecting and turning every element off leaves the valid empty-elements answer.
  fireEvent.click(scatterButton)
  expect(changes[12]).toBe('type=scatter|elements=legend+title')
  for (const key of ['title', 'legend']) fireEvent.click(toggle(key))
  expect(changes[changes.length - 1]).toBe('type=scatter|elements=')
  expect(container.querySelector('[data-ppg-chart-el]')).toBeNull()
})

test('ChartLabItem handles element toggles before type selection, emits on the next type pick, disables controls and guards malformed payloads', () => {
  const changes: string[] = []
  const { container, unmount } = render(wrap(<ChartHarness changes={changes} />))
  const toggleTitle = container.querySelector<HTMLButtonElement>(
    '[data-ppg-chart-element="title"]',
  )!
  const toggleAxis = container.querySelector<HTMLButtonElement>(
    '[data-ppg-chart-element="axis_titles"]',
  )!
  fireEvent.click(toggleTitle)
  fireEvent.click(toggleAxis)
  expect(changes).toEqual([
    'type=|elements=title',
    'type=|elements=axis_titles+title',
  ])
  fireEvent.click(
    container.querySelector<HTMLButtonElement>('[data-ppg-chart-type="column"]')!,
  )
  expect(changes).toEqual([
    'type=|elements=title',
    'type=|elements=axis_titles+title',
    'type=column|elements=axis_titles+title',
  ])
  expect(
    container.querySelector('[data-ppg-chart-preview]')?.getAttribute('data-ppg-chart-preview-type'),
  ).toBe('column')
  unmount()

  const disabled = render(
    wrap(
      <ChartLabItem
        item={chartItem}
        value={undefined}
        onChange={() => undefined}
        disabled
        idPrefix="chart-off"
      />,
    ),
  )
  const buttons = Array.from(disabled.container.querySelectorAll<HTMLButtonElement>('button'))
  expect(buttons.length).toBe(8)
  expect(buttons.every((button) => button.disabled)).toBe(true)
  disabled.unmount()

  const bad = render(
    wrap(
      <ChartLabItem
        item={{ order_index: 1, prompt_th: 'Broken', payload: { kind: 'chart_lab' } as never }}
        value={undefined}
        onChange={() => undefined}
        idPrefix="chart-bad"
      />,
    ),
  )
  expect(bad.container.querySelector('[role="alert"]')?.textContent).toBe(tGames.itemUnavailable)
})

test('StageCueItem renders the scene and timeline, selects cues, assigns slots, emits the canonical answer and clears', () => {
  const changes: string[] = []
  const { container, getByRole } = render(wrap(<StageHarness changes={changes} />))

  const preview = container.querySelector('[data-ppg-stage-preview]')
  expect(preview?.getAttribute('role')).toBe('group')
  expect(preview?.getAttribute('aria-label')).toBe(tGames.stagePreviewLabel)
  expect(preview?.textContent).toContain('Team introduction')
  expect(preview?.textContent).toContain('Team photo')
  expect(preview?.textContent).toContain(tGames.stagePreviewHint)
  expect(container.querySelectorAll('[data-ppg-stage-object]')).toHaveLength(3)
  expect(
    container.querySelector('[data-ppg-stage-timeline]')?.getAttribute('aria-label'),
  ).toBe(tGames.stageTimelineLabel)
  expect(
    container.querySelector('[data-ppg-stage-palette]')?.getAttribute('aria-label'),
  ).toBe(tGames.stageCuePaletteLabel)
  expect(container.textContent).toContain(tGames.stageCueHint)

  const slots = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-stage-slot]'))
  expect(slots).toHaveLength(3)
  expect(slots.every((slot) => slot.getAttribute('data-ppg-stage-slot-state') === 'empty')).toBe(
    true,
  )
  expect(slots[0].textContent).toContain('Start: photo appears')
  expect(slots[0].textContent).toContain(tGames.stageSlotEmpty)
  expect(slots[0].textContent).toContain(tGames.stageSlotDropHint)
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(tGames.stageSlotAria, { slot: 'Start: photo appears' }),
  )

  const cues = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-stage-cue]'))
  expect(cues).toHaveLength(5)
  expect(cues.every((cue) => cue.getAttribute('aria-pressed') === 'false')).toBe(true)
  expect(cues.every((cue) => cue.getAttribute('draggable') === 'true')).toBe(true)
  expect(cues[0].textContent).toContain(tGames.stageEffect.fade)
  expect(cues.every((cue) => cue.textContent?.includes(tGames.stageEffect.fade) || cue.textContent?.includes(tGames.stageEffect.slide) || cue.textContent?.includes(tGames.stageEffect.pulse) || cue.textContent?.includes(tGames.stageEffect.exit) || cue.textContent?.includes(tGames.stageEffect.pop))).toBe(true)
  const cueIds = cues.map((cue) => cue.id)
  expect(new Set(cueIds).size).toBe(cueIds.length)

  const play = container.querySelector<HTMLButtonElement>('[data-ppg-stage-play]')!
  expect(play.disabled).toBe(true)
  expect(play.textContent).toContain(tGames.stagePlayPreview)
  expect(container.textContent).toContain(tGames.stagePlayHint)

  const fadeCue = getByRole('button', {
    name: fill(tGames.stageCueAria, { cue: 'Fade entrance', effect: tGames.stageEffect.fade }),
  }) as HTMLButtonElement
  fireEvent.click(fadeCue)
  expect(fadeCue.getAttribute('aria-pressed')).toBe('true')
  expect(container.querySelector('[data-ppg-stage-live]')?.textContent).toBe(
    fill(tGames.stageCueSelected, { cue: 'Fade entrance', effect: tGames.stageEffect.fade }),
  )
  // With a cue selected, empty slots say tap to place that cue.
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(tGames.stageSlotPlaceAria, { slot: 'Start: photo appears', cue: 'Fade entrance' }),
  )
  expect(slots[0].textContent).toContain(
    fill(tGames.stageSlotPlaceHint, { cue: 'Fade entrance' }),
  )
  expect(slots[0].textContent).not.toContain(tGames.stageSlotDropHint)

  // Tapping the selected cue again toggles it off; no selection reverts to the generic hint.
  fireEvent.click(fadeCue)
  expect(fadeCue.getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[data-ppg-stage-live]')?.textContent).toBe(
    tGames.selectionCleared,
  )
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(tGames.stageSlotAria, { slot: 'Start: photo appears' }),
  )
  expect(slots[0].textContent).toContain(tGames.stageSlotDropHint)

  fireEvent.click(fadeCue)
  fireEvent.click(slots[0])
  expect(slots[0].getAttribute('data-ppg-stage-slot-state')).toBe('assigned')
  expect(slots[0].querySelector('[data-ppg-stage-slot-chip="fade_in"]')?.textContent).toContain(
    'Fade entrance',
  )
  expect(slots[0].textContent).toContain(tGames.stageSlotClearHint)
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(tGames.stageSlotAssignedAria, {
      slot: 'Start: photo appears',
      cue: 'Fade entrance',
      effect: tGames.stageEffect.fade,
    }),
  )
  expect(fadeCue.getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[data-ppg-stage-live]')?.textContent).toBe(
    fill(tGames.stageCueAssigned, {
      cue: 'Fade entrance',
      effect: tGames.stageEffect.fade,
      slot: 'Start: photo appears',
    }),
  )
  // A single slot assignment emits the canonical partial draft.
  expect(changes).toEqual(['s1=fade_in'])

  fireEvent.click(
    getByRole('button', {
      name: fill(tGames.stageCueAria, { cue: 'Pulse emphasis', effect: tGames.stageEffect.pulse }),
    }),
  )
  // Selecting a cue while a slot is assigned switches its hint/aria to replace.
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(tGames.stageSlotReplaceAria, {
      slot: 'Start: photo appears',
      cue: 'Fade entrance',
      effect: tGames.stageEffect.fade,
      next: 'Pulse emphasis',
      nextEffect: tGames.stageEffect.pulse,
    }),
  )
  expect(slots[0].textContent).toContain(
    fill(tGames.stageSlotReplaceHint, { cue: 'Pulse emphasis' }),
  )
  expect(slots[0].textContent).not.toContain(tGames.stageSlotClearHint)
  expect(slots[1].getAttribute('aria-label')).toBe(
    fill(tGames.stageSlotPlaceAria, {
      slot: 'Middle: title catches the eye',
      cue: 'Pulse emphasis',
    }),
  )
  fireEvent.click(slots[1])
  expect(changes).toEqual(['s1=fade_in', 's1=fade_in|s2=pulse'])
  fireEvent.click(
    getByRole('button', {
      name: fill(tGames.stageCueAria, { cue: 'Zoom exit', effect: tGames.stageEffect.exit }),
    }),
  )
  fireEvent.click(slots[2])
  expect(changes).toEqual([
    's1=fade_in',
    's1=fade_in|s2=pulse',
    's1=fade_in|s2=pulse|s3=exit_zoom',
  ])
  expect(play.disabled).toBe(false)
  expect(container.querySelector('[data-ppg-stage-live]')?.textContent).toBe(
    fill(tGames.stageCueAssigned, {
      cue: 'Zoom exit',
      effect: tGames.stageEffect.exit,
      slot: 'End: credits leave',
    }),
  )

  // Changing a slot replaces its cue and keeps the canonical sorted answer.
  fireEvent.click(
    getByRole('button', {
      name: fill(tGames.stageCueAria, { cue: 'Pop entrance', effect: tGames.stageEffect.pop }),
    }),
  )
  fireEvent.click(slots[1])
  expect(changes).toEqual([
    's1=fade_in',
    's1=fade_in|s2=pulse',
    's1=fade_in|s2=pulse|s3=exit_zoom',
    's1=fade_in|s2=pop_in|s3=exit_zoom',
  ])

  // Tapping an assigned slot with no cue selected clears it and emits the partial draft.
  fireEvent.click(slots[1])
  expect(slots[1].getAttribute('data-ppg-stage-slot-state')).toBe('empty')
  expect(changes[changes.length - 1]).toBe('s1=fade_in|s3=exit_zoom')
  expect(container.querySelector('[data-ppg-stage-live]')?.textContent).toBe(
    fill(tGames.stageCueCleared, { slot: 'Middle: title catches the eye' }),
  )
  // Clearing every remaining slot ends at the empty draft.
  fireEvent.click(slots[0])
  fireEvent.click(slots[2])
  expect(changes[changes.length - 1]).toBe('')
})

test('StageCueItem supports HTML5 drag-and-drop onto timeline slots', () => {
  const changes: string[] = []
  const { container } = render(wrap(<StageHarness changes={changes} />))
  const slot1 = container.querySelector<HTMLButtonElement>('[data-ppg-stage-slot="s1"]')!
  const slot2 = container.querySelector<HTMLButtonElement>('[data-ppg-stage-slot="s2"]')!
  const cueSlide = container.querySelector<HTMLButtonElement>('[data-ppg-stage-cue="slide_in"]')!
  const cuePulse = container.querySelector<HTMLButtonElement>('[data-ppg-stage-cue="pulse"]')!
  const cueFade = container.querySelector<HTMLButtonElement>('[data-ppg-stage-cue="fade_in"]')!

  fireEvent.dragStart(cueSlide)
  expect(cueSlide.getAttribute('aria-pressed')).toBe('true')
  fireEvent.dragOver(slot1)
  expect(slot1.getAttribute('data-ppg-zone-dragover')).toBe('true')
  fireEvent.dragLeave(slot1)
  expect(slot1.getAttribute('data-ppg-zone-dragover')).toBeNull()
  fireEvent.dragOver(slot1)
  fireEvent.drop(slot1)
  expect(slot1.getAttribute('data-ppg-zone-dragover')).toBeNull()
  expect(slot1.getAttribute('data-ppg-stage-slot-state')).toBe('assigned')
  expect(slot1.textContent).toContain('Wipe entrance')
  expect(cueSlide.getAttribute('aria-pressed')).toBe('false')

  fireEvent.dragStart(cueFade)
  fireEvent.dragOver(slot3()!)
  fireEvent.drop(slot3()!)
  fireEvent.dragStart(cuePulse)
  fireEvent.dragOver(slot2)
  fireEvent.drop(slot2)
  expect(changes).toEqual([
    's1=slide_in',
    's1=slide_in|s3=fade_in',
    's1=slide_in|s2=pulse|s3=fade_in',
  ])

  function slot3() {
    return container.querySelector<HTMLButtonElement>('[data-ppg-stage-slot="s3"]')
  }
})

test('StageCueItem Play Preview animates objects sequentially with cue effects, announces beats, resets, replays and cleans up timers', () => {
  vi.useFakeTimers()
  const changes: string[] = []
  const { container, unmount } = render(wrap(<StageHarness changes={changes} />))

  const assign = (cueKey: string, slotKey: string) => {
    fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-stage-cue="${cueKey}"]`)!)
    fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-stage-slot="${slotKey}"]`)!)
  }
  assign('fade_in', 's1')
  assign('pulse', 's2')
  assign('exit_zoom', 's3')
  expect(changes).toEqual([
    's1=fade_in',
    's1=fade_in|s2=pulse',
    's1=fade_in|s2=pulse|s3=exit_zoom',
  ])

  const object = (key: string) =>
    container.querySelector<HTMLLIElement>(`[data-ppg-stage-object="${key}"]`)!
  const live = container.querySelector('[data-ppg-stage-live]')!
  const play = container.querySelector<HTMLButtonElement>('[data-ppg-stage-play]')!
  const preview = container.querySelector<HTMLElement>('[data-ppg-stage-preview]')!
  // Play sits before the preview so phone users can reach it and see the animation.
  expect(play.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const scrollSpy = vi.fn()
  Object.defineProperty(preview, 'scrollIntoView', {
    value: scrollSpy,
    configurable: true,
    writable: true,
  })

  expect(play.disabled).toBe(false)
  expect(play.textContent).toContain(tGames.stagePlayPreview)
  expect(vi.getTimerCount()).toBe(0)

  fireEvent.click(play)
  // Play stays enabled (focus is kept) while playing; the guard ignores re-clicks.
  expect(play.disabled).toBe(false)
  expect(play.getAttribute('aria-busy')).toBe('true')
  expect(play.textContent).toContain(tGames.stagePlaying)
  expect(scrollSpy).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
  expect(object('obj1').getAttribute('data-ppg-stage-effect')).toBe('fade')
  expect(object('obj1').className).toContain('ppg-game-effect-fade')
  expect(object('obj1').getAttribute('data-ppg-stage-current')).toBe('true')
  expect(object('obj2').getAttribute('data-ppg-stage-effect')).toBeNull()
  expect(live.getAttribute('aria-live')).toBe('polite')
  expect(live.textContent).toBe(
    fill(tGames.stagePlayStep, {
      slot: 'Start: photo appears',
      cue: 'Fade entrance',
      effect: tGames.stageEffect.fade,
      object: 'Team photo',
    }),
  )
  expect(vi.getTimerCount()).toBe(3)

  // A second click while playing is ignored (same timers and announcement).
  fireEvent.click(play)
  expect(vi.getTimerCount()).toBe(3)
  expect(live.textContent).toContain('Team photo')

  act(() => {
    vi.advanceTimersByTime(900)
  })
  expect(object('obj1').getAttribute('data-ppg-stage-effect')).toBe('fade')
  expect(object('obj2').getAttribute('data-ppg-stage-effect')).toBe('pulse')
  expect(object('obj2').className).toContain('ppg-game-effect-pulse')
  expect(object('obj2').getAttribute('data-ppg-stage-current')).toBe('true')
  expect(object('obj3').getAttribute('data-ppg-stage-effect')).toBeNull()
  expect(live.textContent).toBe(
    fill(tGames.stagePlayStep, {
      slot: 'Middle: title catches the eye',
      cue: 'Pulse emphasis',
      effect: tGames.stageEffect.pulse,
      object: 'Title card',
    }),
  )

  act(() => {
    vi.advanceTimersByTime(900)
  })
  expect(object('obj3').getAttribute('data-ppg-stage-effect')).toBe('exit')
  expect(object('obj3').className).toContain('ppg-game-effect-exit')
  expect(live.textContent).toBe(
    fill(tGames.stagePlayStep, {
      slot: 'End: credits leave',
      cue: 'Zoom exit',
      effect: tGames.stageEffect.exit,
      object: 'Credits',
    }),
  )

  act(() => {
    vi.advanceTimersByTime(900)
  })
  expect(vi.getTimerCount()).toBe(0)
  expect(play.disabled).toBe(false)
  expect(play.getAttribute('aria-busy')).toBeNull()
  expect(play.textContent).toContain(tGames.stagePlayAgain)
  expect(live.textContent).toBe(tGames.stagePlayDone)
  // Objects reset after the preview.
  for (const key of ['obj1', 'obj2', 'obj3']) {
    expect(object(key).getAttribute('data-ppg-stage-effect')).toBeNull()
    expect(object(key).className).not.toContain('ppg-game-effect')
    expect(object(key).getAttribute('data-ppg-stage-current')).toBeNull()
  }

  // Replaying restarts the sequence from the first beat.
  fireEvent.click(play)
  expect(object('obj1').getAttribute('data-ppg-stage-effect')).toBe('fade')
  expect(object('obj3')).toBeTruthy()
  expect(object('obj3').getAttribute('data-ppg-stage-effect')).toBeNull()
  expect(live.textContent).toContain('Team photo')

  // Unmounting mid-play clears every pending timer.
  expect(vi.getTimerCount()).toBeGreaterThan(0)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

test('StageCueItem Play Preview animates the object referenced by slot.object_key, not the slot index', () => {
  vi.useFakeTimers()
  const remappedItem: GameItem = {
    order_index: 7,
    prompt_th: 'Remap objects',
    payload: {
      kind: 'stage_cue',
      scene: {
        title_th: 'Remap scene',
        objects: [
          { key: 'obj3', label_th: 'Credits' },
          { key: 'obj1', label_th: 'Team photo' },
          { key: 'obj2', label_th: 'Title card' },
        ],
      },
      slots: [
        { key: 's1', label_th: 'Beat one', object_key: 'obj1' },
        { key: 's2', label_th: 'Beat two', object_key: 'obj2' },
        { key: 's3', label_th: 'Beat three', object_key: 'obj3' },
      ],
      cueOptions: [
        { key: 'fade_in', label_th: 'Fade entrance', effect: 'fade' },
        { key: 'pulse', label_th: 'Pulse emphasis', effect: 'pulse' },
        { key: 'exit_zoom', label_th: 'Zoom exit', effect: 'exit' },
        { key: 'pop_in', label_th: 'Pop entrance', effect: 'pop' },
      ],
    },
  }
  const { container } = render(
    wrap(
      <StageCueItem
        item={remappedItem}
        value="s1=fade_in|s2=pulse|s3=exit_zoom"
        onChange={() => undefined}
        idPrefix="stage-remap"
      />,
    ),
  )
  const object = (key: string) =>
    container.querySelector<HTMLLIElement>(`[data-ppg-stage-object="${key}"]`)!
  const live = container.querySelector('[data-ppg-stage-live]')!
  const play = container.querySelector<HTMLButtonElement>('[data-ppg-stage-play]')!
  fireEvent.click(play)
  // obj1 is not first in scene.objects, so index-based mapping would pick obj3.
  expect(object('obj1').getAttribute('data-ppg-stage-effect')).toBe('fade')
  expect(object('obj3').getAttribute('data-ppg-stage-effect')).toBeNull()
  expect(live.textContent).toBe(
    fill(tGames.stagePlayStep, {
      slot: 'Beat one',
      cue: 'Fade entrance',
      effect: tGames.stageEffect.fade,
      object: 'Team photo',
    }),
  )
  act(() => {
    vi.advanceTimersByTime(900)
  })
  expect(object('obj2').getAttribute('data-ppg-stage-effect')).toBe('pulse')
  expect(live.textContent).toBe(
    fill(tGames.stagePlayStep, {
      slot: 'Beat two',
      cue: 'Pulse emphasis',
      effect: tGames.stageEffect.pulse,
      object: 'Title card',
    }),
  )
  act(() => {
    vi.advanceTimersByTime(900)
  })
  expect(object('obj3').getAttribute('data-ppg-stage-effect')).toBe('exit')
  expect(live.textContent).toBe(
    fill(tGames.stagePlayStep, {
      slot: 'Beat three',
      cue: 'Zoom exit',
      effect: tGames.stageEffect.exit,
      object: 'Credits',
    }),
  )
})

test('StageCueItem clears pending previews on assignment changes, disables controls when submitting and guards malformed payloads', () => {
  vi.useFakeTimers()
  const changes: string[] = []
  const { container, unmount } = render(wrap(<StageHarness changes={changes} />))
  const assign = (cueKey: string, slotKey: string) => {
    fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-stage-cue="${cueKey}"]`)!)
    fireEvent.click(container.querySelector<HTMLButtonElement>(`[data-ppg-stage-slot="${slotKey}"]`)!)
  }
  assign('fade_in', 's1')
  assign('pulse', 's2')
  assign('exit_zoom', 's3')
  fireEvent.click(container.querySelector<HTMLButtonElement>('[data-ppg-stage-play]')!)
  expect(vi.getTimerCount()).toBe(3)
  // Changing an assignment stops the running preview and cancels its timers.
  assign('pop_in', 's1')
  expect(vi.getTimerCount()).toBe(0)
  expect(
    container.querySelector('[data-ppg-stage-preview]')?.getAttribute('data-ppg-stage-playing'),
  ).toBe('false')
  expect(container.querySelector('[data-ppg-stage-object="obj1"]')?.getAttribute('data-ppg-stage-effect')).toBeNull()
  expect(changes[changes.length - 1]).toBe('s1=pop_in|s2=pulse|s3=exit_zoom')
  unmount()

  const disabled = render(
    wrap(
      <StageCueItem
        item={stageItem}
        value="s1=fade_in|s2=pulse|s3=exit_zoom"
        onChange={() => undefined}
        disabled
        idPrefix="stage-off"
      />,
    ),
  )
  const buttons = Array.from(disabled.container.querySelectorAll<HTMLButtonElement>('button'))
  expect(buttons.length).toBeGreaterThan(0)
  expect(buttons.every((button) => button.disabled)).toBe(true)
  expect(
    Array.from(disabled.container.querySelectorAll('[data-ppg-stage-cue]')).every(
      (cue) => cue.getAttribute('draggable') === 'false',
    ),
  ).toBe(true)
  disabled.unmount()

  const bad = render(
    wrap(
      <StageCueItem
        item={{ order_index: 1, prompt_th: 'Broken', payload: {} as never }}
        value={undefined}
        onChange={() => undefined}
        idPrefix="stage-bad"
      />,
    ),
  )
  expect(bad.container.querySelector('[role="alert"]')?.textContent).toBe(tGames.itemUnavailable)
})
