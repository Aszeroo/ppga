/**
 * @vit-environment jsdom
 */
import { useState, type ReactNode } from 'react'
import { afterEach, expect, test } from 'vitest'

import { cleanup, fireEvent, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { StoryOrderItem } from '../../components/games/StoryOrderItem'
import type { GameItem } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const g = thMessages.games as unknown as Record<string, string>

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')
}

function wrap(node: ReactNode) {
  return <NextIntlClientProvider locale="th" messages={thMessages}>{node}</NextIntlClientProvider>
}

const storyItem: GameItem = {
  order_index: 1,
  prompt_th: 'Order the story cards',
  payload: {
    kind: 'story_order',
    scene_title_th: 'Open, problem, close',
    slots: [
      { key: 's1', label_th: 'Opening' },
      { key: 's2', label_th: 'Problem' },
      { key: 's3', label_th: 'Evidence' },
      { key: 's4', label_th: 'Closing' },
    ],
    cards: [
      { key: 'a', text_th: 'Card A' },
      { key: 'b', text_th: 'Card B' },
      { key: 'c', text_th: 'Card C' },
      { key: 'd', text_th: 'Card D' },
    ],
  },
}

function StoryHarness({ changes, initial = '' }: { changes: string[]; initial?: string }) {
  const [value, setValue] = useState(initial)
  return (
    <StoryOrderItem
      item={storyItem}
      value={value || undefined}
      onChange={(next) => {
        changes.push(next)
        setValue(next)
      }}
      idPrefix="story-1"
    />
  )
}

test('StoryOrderItem renders the scene, ordered slots with arrows and a scrambled non-answer tray', () => {
  const changes: string[] = []
  const { container } = render(wrap(<StoryHarness changes={changes} />))

  expect(container.querySelector('[data-ppg-story-order="true"]')).toBeTruthy()
  expect(container.querySelector('[data-ppg-story-scene-title]')?.textContent).toBe(
    'Open, problem, close',
  )
  expect(container.querySelector('[data-ppg-story-scene]')?.getAttribute('aria-label')).toBe(
    g.storySceneLabel,
  )
  expect(container.querySelector('[data-ppg-story-slots]')?.getAttribute('aria-label')).toBe(
    g.storySlotsLabel,
  )
  expect(container.querySelector('[data-ppg-story-cards]')?.getAttribute('aria-label')).toBe(
    g.storyCardsLabel,
  )
  expect(container.querySelector('[data-ppg-story-cards]')?.getAttribute('aria-describedby')).toBe(
    'story-1-story-hint',
  )
  expect(container.textContent).toContain(g.storyHint)

  const slots = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-story-slot]'))
  expect(slots).toHaveLength(4)
  expect(slots.every((slot) => slot.getAttribute('data-ppg-story-slot-state') === 'empty')).toBe(
    true,
  )
  expect(slots.every((slot) => slot.type === 'button')).toBe(true)
  expect(slots[0].textContent).toContain('Opening')
  expect(slots[0].textContent).toContain(g.storySlotDropHint)
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(g.storySlotAria, { slot: 'Opening' }),
  )
  expect(container.querySelectorAll('[data-ppg-story-arrow="true"]')).toHaveLength(3)
  expect(container.querySelector('[data-ppg-story-order="true"] ul[role="list"]')).toBeTruthy()

  const cards = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-story-card]'))
  expect(cards).toHaveLength(4)
  expect(cards.every((card) => card.getAttribute('aria-pressed') === 'false')).toBe(true)
  expect(cards.every((card) => card.getAttribute('draggable') === 'true')).toBe(true)
  expect(cards.every((card) => card.type === 'button')).toBe(true)
  expect(cards.every((card) => card.disabled === false)).toBe(true)
  expect(cards.map((card) => card.getAttribute('data-ppg-story-card')).sort()).toEqual([
    'a',
    'b',
    'c',
    'd',
  ])
  // The tray order is scrambled so the canonical payload order never leaks.
  expect(cards.map((card) => card.getAttribute('data-ppg-story-card'))).not.toEqual([
    'a',
    'b',
    'c',
    'd',
  ])
  const clearAll = container.querySelector<HTMLButtonElement>('[data-ppg-story-clear]')!
  expect(clearAll.disabled).toBe(true)
  expect(container.querySelector('[data-ppg-story-live]')?.getAttribute('aria-live')).toBe('polite')

  const cardA = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="a"]')!
  const cardB = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="b"]')!
  const cardC = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="c"]')!

  // Select a card: aria-pressed + live announcement; tapping again deselects.
  fireEvent.click(cardA)
  expect(cardA.getAttribute('aria-pressed')).toBe('true')
  expect(cardA.querySelector('.ppg-game-story-card-mark')).toBeTruthy()
  expect(container.querySelector('[data-ppg-story-live]')?.textContent).toBe(
    fill(g.storyCardSelected, { card: 'Card A' }),
  )
  expect(cardA.getAttribute('aria-label')).toBe(fill(g.storyCardAria, { card: 'Card A' }))
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(g.storySlotPlaceAria, { slot: 'Opening', card: 'Card A' }),
  )
  expect(slots[0].textContent).toContain(fill(g.storySlotPlaceHint, { card: 'Card A' }))
  fireEvent.click(cardA)
  expect(cardA.getAttribute('aria-pressed')).toBe('false')
  expect(container.querySelector('[data-ppg-story-live]')?.textContent).toBe(g.selectionCleared)

  // Select card -> slot assigns and emits the canonical partial draft.
  fireEvent.click(cardA)
  fireEvent.click(slots[0])
  expect(slots[0].getAttribute('data-ppg-story-slot-state')).toBe('assigned')
  expect(slots[0].querySelector('[data-ppg-story-chip="a"]')?.textContent).toContain('Card A')
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(g.storySlotAssignedAria, { slot: 'Opening', card: 'Card A' }),
  )
  expect(slots[0].textContent).toContain(g.storySlotClearHint)
  expect(cardA.getAttribute('aria-pressed')).toBe('false')
  expect(cardA.disabled).toBe(true)
  expect(cardA.getAttribute('data-ppg-story-card-state')).toBe('used')
  expect(cardA.getAttribute('aria-label')).toBe(fill(g.storyCardUsedAria, { card: 'Card A' }))
  expect(cardA.getAttribute('draggable')).toBe('false')
  expect(cardA.textContent).toContain(g.storyUsedBadge)
  expect(container.querySelector('[data-ppg-story-live]')?.textContent).toBe(
    fill(g.storyAssigned, { card: 'Card A', slot: 'Opening' }),
  )
  expect(changes).toEqual(['s1=a'])

  // Assigning into a later slot keeps canonical slot order.
  fireEvent.click(cardC)
  fireEvent.click(slots[2])
  expect(changes).toEqual(['s1=a', 's1=a|s3=c'])
  expect(cardC.disabled).toBe(true)

  // Selecting a new card while looking at an assigned slot shows replace copy;
  // assigning it replaces the slot and frees the previous card back to the tray.
  fireEvent.click(cardB)
  expect(slots[0].getAttribute('aria-label')).toBe(
    fill(g.storySlotReplaceAria, {
      slot: 'Opening',
      card: 'Card A',
      next: 'Card B',
    }),
  )
  expect(slots[0].textContent).toContain(fill(g.storySlotReplaceHint, { card: 'Card B' }))
  fireEvent.click(slots[0])
  expect(changes).toEqual(['s1=a', 's1=a|s3=c', 's1=b|s3=c'])
  expect(slots[0].querySelector('[data-ppg-story-chip="b"]')?.textContent).toContain('Card B')
  expect(cardA.disabled).toBe(false)
  expect(cardA.getAttribute('data-ppg-story-card-state')).toBe('available')
  expect(cardB.disabled).toBe(true)

  // Tapping an occupied slot with no selection clears it.
  fireEvent.click(slots[0])
  expect(changes).toEqual(['s1=a', 's1=a|s3=c', 's1=b|s3=c', 's3=c'])
  expect(slots[0].getAttribute('data-ppg-story-slot-state')).toBe('empty')
  expect(slots[0].textContent).toContain(g.storySlotDropHint)
  expect(container.querySelector('[data-ppg-story-live]')?.textContent).toBe(
    fill(g.storyCleared, { slot: 'Opening' }),
  )

  // Clear All empties the board and emits an empty draft.
  const clearAllButton = container.querySelector<HTMLButtonElement>('[data-ppg-story-clear]')!
  expect(clearAllButton.disabled).toBe(false)
  fireEvent.click(clearAllButton)
  expect(changes[changes.length - 1]).toBe('')
  expect(
    Array.from(container.querySelectorAll('[data-ppg-story-slot]')).every(
      (slot) => slot.getAttribute('data-ppg-story-slot-state') === 'empty',
    ),
  ).toBe(true)
  expect(container.querySelector('[data-ppg-story-live]')?.textContent).toBe(g.storyClearedAll)
  expect(clearAllButton.disabled).toBe(true)
})

test('StoryOrderItem supports HTML5 drag-and-drop onto slots with drag-over feedback', () => {
  const changes: string[] = []
  const { container } = render(wrap(<StoryHarness changes={changes} />))
  const cardB = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="b"]')!
  const slot2 = container.querySelector<HTMLButtonElement>('[data-ppg-story-slot="s2"]')!
  const slot4 = container.querySelector<HTMLButtonElement>('[data-ppg-story-slot="s4"]')!

  fireEvent.dragStart(cardB)
  expect(cardB.getAttribute('aria-pressed')).toBe('true')
  fireEvent.dragOver(slot2)
  expect(slot2.getAttribute('data-ppg-story-dragover')).toBe('true')
  fireEvent.dragLeave(slot2)
  expect(slot2.getAttribute('data-ppg-story-dragover')).toBeNull()
  fireEvent.dragOver(slot2)
  fireEvent.drop(slot2)
  expect(slot2.getAttribute('data-ppg-story-dragover')).toBeNull()
  expect(slot2.getAttribute('data-ppg-story-slot-state')).toBe('assigned')
  expect(slot2.textContent).toContain('Card B')
  expect(cardB.getAttribute('aria-pressed')).toBe('false')
  expect(cardB.disabled).toBe(true)

  const cardD = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="d"]')!
  fireEvent.dragStart(cardD)
  fireEvent.dragOver(slot4)
  fireEvent.drop(slot4)
  expect(slot4.textContent).toContain('Card D')
  expect(changes).toEqual(['s2=b', 's2=b|s4=d'])
})

test('StoryOrderItem reads an initial answer, disables controls when submitting and guards malformed payloads', () => {
  const changes: string[] = []
  const { container, unmount } = render(
    wrap(<StoryHarness changes={changes} initial="s1=b|s2=d" />),
  )
  expect(container.querySelector('[data-ppg-story-slot="s1"]')?.textContent).toContain('Card B')
  expect(container.querySelector('[data-ppg-story-slot="s2"]')?.textContent).toContain('Card D')
  expect(
    container.querySelector<HTMLButtonElement>('[data-ppg-story-card="b"]')?.disabled,
  ).toBe(true)
  expect(
    container.querySelector<HTMLButtonElement>('[data-ppg-story-card="a"]')?.disabled,
  ).toBe(false)
  unmount()

  const disabled = render(
    wrap(
      <StoryOrderItem
        item={storyItem}
        value="s1=a"
        onChange={() => undefined}
        disabled
        idPrefix="story-off"
      />,
    ),
  )
  const buttons = Array.from(disabled.container.querySelectorAll<HTMLButtonElement>('button'))
  expect(buttons.length).toBeGreaterThan(0)
  expect(buttons.every((button) => button.disabled)).toBe(true)
  expect(
    Array.from(disabled.container.querySelectorAll('[data-ppg-story-card]')).every(
      (card) => card.getAttribute('draggable') === 'false',
    ),
  ).toBe(true)
  disabled.unmount()

  const bad = render(
    wrap(
      <StoryOrderItem
        item={{ order_index: 1, prompt_th: 'Broken', payload: { kind: 'story_order' } as never }}
        value={undefined}
        onChange={() => undefined}
        idPrefix="story-bad"
      />,
    ),
  )
  expect(bad.container.querySelector('[role="alert"]')?.textContent).toBe(g.itemUnavailable)
})

test('StoryOrderItem syncs assignments and clears selection when the parent replaces the value externally', () => {
  const changes: string[] = []
  const view = render(
    wrap(<StoryOrderItem item={storyItem} value="s1=a|s2=b" onChange={() => undefined} idPrefix="story-sync" />),
  )
  expect(view.container.querySelector('[data-ppg-story-slot="s1"]')?.getAttribute('data-ppg-story-slot-state')).toBe('assigned')
  expect(view.container.querySelector('[data-ppg-story-slot="s2"]')?.getAttribute('data-ppg-story-slot-state')).toBe('assigned')
  const cardC = view.container.querySelector<HTMLButtonElement>('[data-ppg-story-card="c"]')!
  fireEvent.click(cardC)
  expect(cardC.getAttribute('aria-pressed')).toBe('true')

  // Parent replaces the draft with an Arcade Rush timeout placeholder.
  view.rerender(
    wrap(
      <StoryOrderItem
        item={storyItem}
        value="s1=__wrong|s2=__wrong|s3=__wrong|s4=__wrong"
        onChange={() => undefined}
        disabled
        idPrefix="story-sync"
      />,
    ),
  )
  expect(
    Array.from(view.container.querySelectorAll('[data-ppg-story-slot]')).every(
      (slot) => slot.getAttribute('data-ppg-story-slot-state') === 'empty',
    ),
  ).toBe(true)
  expect(view.container.querySelector('[data-ppg-story-chip]')).toBeNull()
  expect(
    Array.from(view.container.querySelectorAll('[data-ppg-story-card]')).every(
      (card) =>
        card.getAttribute('data-ppg-story-card-state') === 'available' &&
        card.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)

  // Parent clears the draft entirely; the board stays empty and usable again.
  view.rerender(
    wrap(<StoryOrderItem item={storyItem} value={undefined} onChange={(next) => changes.push(next)} idPrefix="story-sync" />),
  )
  expect(
    Array.from(view.container.querySelectorAll<HTMLButtonElement>('[data-ppg-story-card]')).every(
      (card) => card.disabled === false && card.getAttribute('aria-pressed') === 'false',
    ),
  ).toBe(true)
  expect(changes).toEqual([])
})

test('StoryOrderItem keyboard selection moves focus to the first available slot', () => {
  const changes: string[] = []
  const { container } = render(wrap(<StoryHarness changes={changes} initial="s1=a" />))
  const slots = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-ppg-story-slot]'))
  const cardB = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="b"]')!
  const cardC = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="c"]')!

  cardB.focus()
  fireEvent.keyDown(cardB, { key: 'Enter' })
  expect(cardB.getAttribute('aria-pressed')).toBe('true')
  // s1 is already filled, so focus lands on the first empty slot (s2).
  expect(document.activeElement).toBe(slots[1])
  expect(slots[1].getAttribute('aria-label')).toBe(
    fill(g.storySlotPlaceAria, { slot: 'Problem', card: 'Card B' }),
  )
  fireEvent.click(slots[1])
  expect(changes).toEqual(['s1=a|s2=b'])

  cardC.focus()
  fireEvent.keyDown(cardC, { key: ' ' })
  expect(cardC.getAttribute('aria-pressed')).toBe('true')
  expect(document.activeElement).toBe(slots[2])
  fireEvent.click(slots[2])
  expect(changes).toEqual(['s1=a|s2=b', 's1=a|s2=b|s3=c'])
  expect(slots[2].querySelector('[data-ppg-story-chip="c"]')).toBeTruthy()
})

test('StoryOrderItem drag end without a drop clears the selected card and drag-over state', () => {
  const changes: string[] = []
  const { container } = render(wrap(<StoryHarness changes={changes} />))
  const cardB = container.querySelector<HTMLButtonElement>('[data-ppg-story-card="b"]')!
  const slot2 = container.querySelector<HTMLButtonElement>('[data-ppg-story-slot="s2"]')!

  fireEvent.dragStart(cardB)
  expect(cardB.getAttribute('aria-pressed')).toBe('true')
  fireEvent.dragOver(slot2)
  expect(slot2.getAttribute('data-ppg-story-dragover')).toBe('true')
  // Cancelled drag (no drop): selection and highlight both clear.
  fireEvent.dragEnd(cardB)
  expect(cardB.getAttribute('aria-pressed')).toBe('false')
  expect(cardB.getAttribute('data-ppg-story-card-state')).toBe('available')
  expect(slot2.getAttribute('data-ppg-story-dragover')).toBeNull()
  expect(slot2.getAttribute('data-ppg-story-slot-state')).toBe('empty')
  expect(changes).toEqual([])

  // A subsequent completed drag still assigns normally.
  fireEvent.dragStart(cardB)
  fireEvent.dragOver(slot2)
  fireEvent.drop(slot2)
  fireEvent.dragEnd(cardB)
  expect(slot2.getAttribute('data-ppg-story-slot-state')).toBe('assigned')
  expect(slot2.textContent).toContain('Card B')
  expect(cardB.getAttribute('aria-pressed')).toBe('false')
  expect(changes).toEqual(['s2=b'])
})

test('StoryOrderItem presents 5 and 6-card scenes with a non-canonical tray and no answer leakage', () => {
  const buildItem = (count: number): GameItem => ({
    order_index: 1,
    prompt_th: `Order ${count} story moments`,
    payload: {
      kind: 'story_order',
      scene_title_th: `Scene with ${count} steps`,
      slots: Array.from({ length: count }, (_, index) => ({
        key: `s${index + 1}`,
        label_th: `Step ${index + 1}`,
      })),
      cards: Array.from({ length: count }, (_, index) => ({
        key: `c${index + 1}`,
        text_th: `Moment ${index + 1}`,
      })),
    },
  })
  for (const count of [5, 6]) {
    const changes: string[] = []
    const view = render(
      wrap(
        <StoryOrderItem
          item={buildItem(count)}
          value={undefined}
          onChange={(next) => changes.push(next)}
          idPrefix={`story-${count}`}
        />,
      ),
    )
    const slots = Array.from(view.container.querySelectorAll<HTMLButtonElement>('[data-ppg-story-slot]'))
    const cards = Array.from(view.container.querySelectorAll<HTMLButtonElement>('[data-ppg-story-card]'))
    expect(slots).toHaveLength(count)
    expect(cards).toHaveLength(count)
    expect(view.container.querySelectorAll('[data-ppg-story-arrow="true"]')).toHaveLength(count - 1)
    expect(slots.every((slot) => slot.getAttribute('data-ppg-story-slot-state') === 'empty')).toBe(true)
    const canonicalOrder = Array.from({ length: count }, (_, index) => `c${index + 1}`)
    const trayOrder = cards.map((card) => card.getAttribute('data-ppg-story-card')).sort()
    expect(trayOrder).toEqual(canonicalOrder.slice().sort())
    expect(cards.map((card) => card.getAttribute('data-ppg-story-card'))).not.toEqual(canonicalOrder)
    const canonicalAnswer = canonicalOrder.map((card, index) => `s${index + 1}=${card}`).join('|')
    expect(view.container.textContent).not.toContain(canonicalAnswer)
    expect(view.container.innerHTML).not.toContain(canonicalAnswer)
    expect(view.container.textContent).not.toContain('correct_answer')
    expect(view.container.textContent).not.toContain('answer_key')

    // The last slot works in the larger scenes too; the draft stays canonical.
    fireEvent.click(cards[0])
    fireEvent.click(slots[count - 1])
    expect(changes).toEqual([`s${count}=${cards[0].getAttribute('data-ppg-story-card')}`])
    view.unmount()
  }
})

