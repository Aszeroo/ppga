'use client'

import { useEffect, useRef, useState } from 'react'

import { useTranslations } from 'next-intl'

import { formatOrderAnswer, parseOrderAnswer } from '../../lib/games'
import { readGameOrderCards } from './gameValidation'
import type { GameTemplateItemProps } from './itemTypes'

/**
 * Order Up template (GAME-03): cards in a non-answer presentation order with
 * explicit move-up / move-down buttons (keyboard and touch; no drag needed).
 * State is the ordered card-key list, and every change emits
 * `formatOrderAnswer(keys)` so the submitted answer is the canonical
 * comma-joined order. Movement is announced through a polite live region and
 * focus follows the moved card even when its button reaches a disabled end.
 */
export function OrderUpItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const rawCards = readGameOrderCards(item.payload)
  const cards = rawCards ?? []
  const [announcement, setAnnouncement] = useState('')
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const pendingFocus = useRef<{ key: string; direction: 'up' | 'down' } | null>(null)

  const cardByKey = new Map(cards.map((card) => [card.key, card]))
  const parsed = value ? parseOrderAnswer(value) : []
  const validParsed =
    parsed.length === cards.length &&
    parsed.every((key) => cardByKey.has(key)) &&
    new Set(parsed).size === parsed.length
  const keys = validParsed ? parsed : cards.map((card) => card.key)

  useEffect(() => {
    const pending = pendingFocus.current
    if (!pending) return
    pendingFocus.current = null
    const same = buttonRefs.current[`${pending.key}:${pending.direction}`]
    const other = buttonRefs.current[`${pending.key}:${pending.direction === 'up' ? 'down' : 'up'}`]
    if (same && !same.disabled) same.focus()
    else if (other && !other.disabled) other.focus()
  }, [value])

  if (!rawCards) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="order_up">
        <p className="ppg-state-line" role="alert">{t('itemUnavailable')}</p>
      </div>
    )
  }

  const move = (index: number, direction: 'up' | 'down') => {
    if (disabled) return
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= keys.length) return
    const next = keys.slice()
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    const card = cardByKey.get(moved)
    pendingFocus.current = { key: moved, direction }
    onChange(formatOrderAnswer(next))
    setAnnouncement(
      t('orderMoved', {
        text: card?.text_th ?? moved,
        position: String(target + 1),
      }),
    )
  }

  const promptId = `${idPrefix}-prompt`
  const hintId = `${idPrefix}-hint`

  return (
    <div className="ppg-game-item" data-ppg-game-template="order_up">
      <p id={promptId} className="ppg-game-prompt">{item.prompt_th}</p>
      <p id={hintId} className="ppg-game-hint">{t('orderHint')}</p>
      <ol
        className="ppg-game-order-list"
        role="list"
        aria-labelledby={promptId}
        aria-describedby={hintId}
        data-ppg-order-list="true"
      >
        {keys.map((key, index) => {
          const card = cardByKey.get(key)
          const text = card?.text_th ?? key
          return (
            <li key={key} className="ppg-game-order-card" data-ppg-order-card={key}>
              <span className="ppg-game-order-pos" aria-hidden="true">{index + 1}</span>
              <span className="ppg-game-order-text">{text}</span>
              <span className="ppg-game-order-actions">
                <button
                  type="button"
                  className="ppg-game-order-btn"
                  data-ppg-order-move="up"
                  aria-label={t('moveUp', { text })}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, 'up')}
                  ref={(node) => {
                    buttonRefs.current[`${key}:up`] = node
                  }}
                >
                  <span aria-hidden="true">&#8593;</span>
                </button>
                <button
                  type="button"
                  className="ppg-game-order-btn"
                  data-ppg-order-move="down"
                  aria-label={t('moveDown', { text })}
                  disabled={disabled || index === keys.length - 1}
                  onClick={() => move(index, 'down')}
                  ref={(node) => {
                    buttonRefs.current[`${key}:down`] = node
                  }}
                >
                  <span aria-hidden="true">&#8595;</span>
                </button>
              </span>
            </li>
          )
        })}
      </ol>
      <p className="ppg-game-sr-only" role="status" aria-live="polite" data-ppg-order-live="true">
        {announcement}
      </p>
    </div>
  )
}
