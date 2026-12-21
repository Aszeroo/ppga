/**
 * @vit-environment jsdom
 */
import { useState, type ReactNode } from 'react'
import { test, expect, afterEach } from 'vitest'

import { render, cleanup, fireEvent, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { SlideDoctorItem } from '../../components/games/SlideDoctorItem'
import { QuickMatchItem } from '../../components/games/QuickMatchItem'
import { OrderUpItem } from '../../components/games/OrderUpItem'
import type { GameItem } from '../../lib/games'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

const tGames = thMessages.games as unknown as {
  chooseOne: string
  mockSlideLabel: string
  orderHint: string
  moveUp: string
  moveDown: string
  orderMoved: string
  itemUnavailable: string
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')
}

function wrap(node: ReactNode) {
  return <NextIntlClientProvider locale="th" messages={thMessages}>{node}</NextIntlClientProvider>
}

const slideItem: GameItem = {
  order_index: 3,
  prompt_th: 'What is wrong with this slide?',
  payload: {
    slide: { title_th: 'Too much text', lines: ['First bullet', 'Second bullet'] },
    options: [
      { key: 'a', text_th: 'Make the font larger' },
      { key: 'b', text_th: 'Split the text into two slides' },
    ],
  },
}

const quickItem: GameItem = {
  order_index: 2,
  prompt_th: 'Which chart fits?',
  payload: {
    options: [
      { key: 'a', text_th: 'Column chart' },
      { key: 'b', text_th: 'Line chart' },
      { key: 'c', text_th: 'Pie chart' },
    ],
  },
}

const orderItem: GameItem = {
  order_index: 1,
  prompt_th: 'Put the steps in order',
  payload: {
    cards: [
      { key: 'c', text_th: 'Step C' },
      { key: 'a', text_th: 'Step A' },
      { key: 'b', text_th: 'Step B' },
    ],
  },
}

test('SlideDoctorItem renders a labelled mock slide and an accessible fieldset radio group with unique ids/names', () => {
  const onChange = () => undefined
  const { container, getByRole } = render(
    wrap(
      <>
        <SlideDoctorItem item={slideItem} value="b" onChange={onChange} idPrefix="item-a" />
        <SlideDoctorItem item={{ ...slideItem, order_index: 4, prompt_th: 'Second prompt' }} value={undefined} onChange={onChange} idPrefix="item-b" />
      </>,
    ),
  )

  const slides = container.querySelectorAll('[data-ppg-game-slide]')
  expect(slides).toHaveLength(2)
  expect(slides[0].getAttribute('role')).toBe('group')
  expect(slides[0].getAttribute('aria-label')).toBe(tGames.mockSlideLabel)
  expect(slides[0].textContent).toContain('Too much text')
  expect(slides[0].textContent).toContain('First bullet')
  expect(slides[0].textContent).toContain('Second bullet')

  const group = getByRole('group', { name: 'What is wrong with this slide?' })
  expect(group.tagName.toLowerCase()).toBe('fieldset')
  expect(group.querySelector('legend')?.textContent).toBe(tGames.chooseOne)

  const radios = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
  expect(radios).toHaveLength(4)
  const ids = radios.map((radio) => radio.id)
  expect(new Set(ids).size).toBe(ids.length)
  // Each item's radios share one group name, and the two items do not collide.
  expect(radios[0].name).toBe(radios[1].name)
  expect(radios[0].name).not.toBe(radios[2].name)
  expect(radios[0].name).toContain('item-a')
  expect(radios[2].name).toContain('item-b')

  const groupQueries = within(group)
  const selected = groupQueries.getByLabelText('Split the text into two slides') as HTMLInputElement
  expect(selected.checked).toBe(true)
  // Selection carries a visible non-colour checkmark marker (aria-hidden).
  const selectedLabel = selected.closest('label')!
  expect(selectedLabel.querySelector('[data-ppg-option-marker="selected"]')).toBeTruthy()
  expect(selectedLabel.querySelector('[data-ppg-option-marker="selected"] [data-ppg-icon="check"]')).toBeTruthy()
  expect(selectedLabel.querySelector('[data-ppg-option-marker]')?.getAttribute('aria-hidden')).toBe('true')
  const other = groupQueries.getByLabelText('Make the font larger') as HTMLInputElement
  expect(other.checked).toBe(false)
  const otherLabel = other.closest('label')!
  expect(otherLabel.querySelector('[data-ppg-option-marker="unselected"]')).toBeTruthy()
  expect(otherLabel.querySelector('[data-ppg-icon="check"]')).toBeNull()
  fireEvent.click(other)
})

test('SlideDoctorItem calls onChange with the selected option key', () => {
  const received: string[] = []
  const { getByLabelText } = render(
    wrap(<SlideDoctorItem item={slideItem} value={undefined} onChange={(value) => received.push(value)} idPrefix="item-a" />),
  )
  fireEvent.click(getByLabelText('Make the font larger'))
  expect(received).toEqual(['a'])
})

test('QuickMatchItem renders a fieldset radio grid named by the prompt', () => {
  const received: string[] = []
  const { getByRole, container } = render(
    wrap(
      <QuickMatchItem
        item={quickItem}
        value="c"
        onChange={(value) => received.push(value)}
        idPrefix="quick-2"
      />,
    ),
  )
  const group = getByRole('group', { name: 'Which chart fits?' })
  expect(group.tagName.toLowerCase()).toBe('fieldset')
  expect(group.querySelector('legend')?.textContent).toBe(tGames.chooseOne)
  const radios = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
  expect(radios.map((radio) => radio.value)).toEqual(['a', 'b', 'c'])
  expect(radios.every((radio) => radio.name === 'quick-2-choice')).toBe(true)
  expect(radios.every((radio) => radio.id.startsWith('quick-2-opt-'))).toBe(true)
  const pie = getByRole('radio', { name: /Pie chart/ }) as HTMLInputElement
  expect(pie.checked).toBe(true)
  const pieLabel = pie.closest('label')!
  expect(pieLabel.querySelector('[data-ppg-option-marker="selected"] [data-ppg-icon="check"]')).toBeTruthy()
  const column = getByRole('radio', { name: /Column chart/ }) as HTMLInputElement
  expect(column.closest('label')?.querySelector('[data-ppg-option-marker="unselected"]')).toBeTruthy()
  fireEvent.click(column)
  expect(received).toEqual(['a'])
})

function OrderHarness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial)
  return (
    <OrderUpItem
      item={orderItem}
      value={value}
      onChange={setValue}
      idPrefix="order-1"
    />
  )
}

test('OrderUpItem exposes ordered cards with accessible move buttons, disabled ends, announcements and focus following', () => {
  const { container, getByRole } = render(wrap(<OrderHarness initial="c,a,b" />))

  const list = container.querySelector('ol[data-ppg-order-list]')
  expect(list?.getAttribute('role')).toBe('list')
  expect(list?.getAttribute('aria-labelledby')).toBe('order-1-prompt')
  expect(list?.getAttribute('aria-describedby')).toBe('order-1-hint')
  expect(container.querySelector('#order-1-hint')?.textContent).toBe(tGames.orderHint)

  const keys = () =>
    Array.from(container.querySelectorAll('[data-ppg-order-card]')).map((el) =>
      el.getAttribute('data-ppg-order-card'),
    )
  expect(keys()).toEqual(['c', 'a', 'b'])
  // Visible position numbers.
  expect(
    Array.from(container.querySelectorAll('.ppg-game-order-pos')).map((el) => el.textContent),
  ).toEqual(['1', '2', '3'])

  // Accessible names combine the card text and the direction.
  const upC = getByRole('button', { name: fill(tGames.moveUp, { text: 'Step C' }) })
  const downC = getByRole('button', { name: fill(tGames.moveDown, { text: 'Step C' }) })
  const upB = getByRole('button', { name: fill(tGames.moveUp, { text: 'Step B' }) })
  const downB = getByRole('button', { name: fill(tGames.moveDown, { text: 'Step B' }) })
  expect((upC as HTMLButtonElement).disabled).toBe(true)
  expect((downB as HTMLButtonElement).disabled).toBe(true)
  expect((downC as HTMLButtonElement).disabled).toBe(false)
  expect((upB as HTMLButtonElement).disabled).toBe(false)
  // Native buttons are keyboard operable without drag.
  expect(upC.tagName.toLowerCase()).toBe('button')
  expect(upC.getAttribute('type')).toBe('button')

  fireEvent.click(downC)
  expect(keys()).toEqual(['a', 'c', 'b'])
  const live = container.querySelector('[data-ppg-order-live]')
  expect(live?.getAttribute('role')).toBe('status')
  expect(live?.getAttribute('aria-live')).toBe('polite')
  expect(live?.textContent).toBe(fill(tGames.orderMoved, { text: 'Step C', position: '2' }))
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    fill(tGames.moveDown, { text: 'Step C' }),
  )

  // Move Step C back to the top: its up button becomes disabled, so focus
  // falls to its usable down button instead of being lost.
  const upCNow = getByRole('button', { name: fill(tGames.moveUp, { text: 'Step C' }) })
  expect((upCNow as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(upCNow)
  expect(keys()).toEqual(['c', 'a', 'b'])
  expect(live?.textContent).toBe(fill(tGames.orderMoved, { text: 'Step C', position: '1' }))
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    fill(tGames.moveDown, { text: 'Step C' }),
  )

  fireEvent.click(upB)
  expect(keys()).toEqual(['c', 'b', 'a'])
  expect(live?.textContent).toBe(fill(tGames.orderMoved, { text: 'Step B', position: '2' }))
  expect(document.activeElement?.getAttribute('aria-label')).toBe(
    fill(tGames.moveUp, { text: 'Step B' }),
  )
})

test('OrderUpItem disables every control when disabled and falls back gracefully on a malformed payload', () => {
  const { container } = render(
    wrap(
      <OrderUpItem
        item={orderItem}
        value="a,b,c"
        onChange={() => undefined}
        disabled
        idPrefix="order-1"
      />,
    ),
  )
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.ppg-game-order-btn'))
  expect(buttons.length).toBe(6)
  expect(buttons.every((button) => button.disabled)).toBe(true)

  cleanup()
  const bad = render(
    wrap(
      <OrderUpItem
        item={{ order_index: 1, prompt_th: 'Broken', payload: {} as never }}
        value={undefined}
        onChange={() => undefined}
        idPrefix="order-bad"
      />,
    ),
  )
  expect(bad.container.querySelector('[role="alert"]')?.textContent).toBe(tGames.itemUnavailable)
})
