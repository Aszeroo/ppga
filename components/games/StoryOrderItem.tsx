'use client'

import { useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'

import { useTranslations } from 'next-intl'

import {
  formatStoryOrderAnswer,
  gameStoryOrderPayload,
  parseStoryOrderAnswer,
  type StoryOrderCard,
  type StoryOrderSlot,
} from '../../lib/games'
import { Icon } from '../Icon'
import type { GameTemplateItemProps } from './itemTypes'

function hashSeed(input: string): number {
  let hash = 2166136261
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/**
 * Deterministically scramble the tray so the canonical payload order (which is
 * the answer order) is never shown on screen. Seeded twice (item order + scene
 * title) so re-renders are stable and an identity permutation is avoided.
 */
function scrambleCards(
  cards: readonly StoryOrderCard[],
  orderIndex: number,
  sceneTitle: string,
): StoryOrderCard[] {
  const list = cards.slice()
  let state = hashSeed(`${orderIndex}:${sceneTitle}`) || 1
  for (let index = list.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const swapIndex = state % (index + 1)
    const current = list[index]
    list[index] = list[swapIndex]
    list[swapIndex] = current
  }
  if (list.length > 1 && list.every((card, index) => card.key === cards[index].key)) {
    const first = list.shift()
    if (first) list.push(first)
  }
  return list
}

function readAssignmentsFromKeys(
  value: string | undefined,
  slotKeys: readonly string[],
  cardKeys: Set<string>,
): Record<string, string> {
  if (!value) return {}
  const parsed = parseStoryOrderAnswer(value)
  const assignments: Record<string, string> = {}
  const used = new Set<string>()
  for (const slotKey of slotKeys) {
    const cardKey = parsed[slotKey]
    if (cardKey && cardKeys.has(cardKey) && !used.has(cardKey)) {
      assignments[slotKey] = cardKey
      used.add(cardKey)
    }
  }
  return assignments
}

function readAssignments(
  value: string | undefined,
  slots: readonly StoryOrderSlot[],
  cardKeys: Set<string>,
): Record<string, string> {
  return readAssignmentsFromKeys(
    value,
    slots.map((slot) => slot.key),
    cardKeys,
  )
}

/**
 * Story Order template (GAME-05 chapter games).
 *
 * A storybook scene shows the ordered story slots (4-6) and a scrambled tray
 * of content cards. Tap/click a card to select it then tap a slot, or drag the
 * card onto a slot. Each card is used once: placed cards are disabled in the
 * tray, assigning a selected card to an occupied slot replaces it (the old
 * card returns to the tray), and tapping an assigned slot with no selection
 * clears it. A Clear All action resets the board. Every change emits the
 * canonical (possibly partial) `s1=<card>|s2=<card>|...` draft (empty -> '')
 * so the player can keep partial progress across Prev/Next; the player gates
 * submit on `isGameAnswerComplete`.
 */
export function StoryOrderItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const payload = gameStoryOrderPayload(item.payload)

  const slotKeys = payload?.slots.map((slot) => slot.key) ?? []
  const cardKeys = new Set(payload?.cards.map((card) => card.key) ?? [])
  const slotKeySet = new Set(slotKeys)
  const [assignments, setAssignments] = useState<Record<string, string>>(() =>
    payload ? readAssignments(value, payload.slots, cardKeys) : {},
  )
  const [selectedCard, setSelectedCard] = useState<string | null>(null)
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null)
  const dragCardRef = useRef<string | null>(null)
  const slotRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [announcement, setAnnouncement] = useState('')
  const slotSignature = payload ? payload.slots.map((slot) => slot.key).join('|') : ''
  const cardSignature = payload ? payload.cards.map((card) => card.key).join('|') : ''
  const externalSnapshot = JSON.stringify([value ?? null, slotSignature, cardSignature])
  const [syncedSnapshot, setSyncedSnapshot] = useState(externalSnapshot)

  // Keep local board state in sync when the parent replaces the answer
  // externally (for example Arcade Rush timeout / heartbreak placeholders),
  // and drop any stale selected card or drag highlight. This is the React
  // "adjust state when a prop changes" render-time pattern (no effect).
  if (payload && externalSnapshot !== syncedSnapshot) {
    setSyncedSnapshot(externalSnapshot)
    const slotKeys = slotSignature ? slotSignature.split('|') : []
    const validCards = new Set(cardSignature ? cardSignature.split('|') : [])
    setAssignments(readAssignmentsFromKeys(value, slotKeys, validCards))
    setSelectedCard(null)
    setDragOverSlot(null)
  }

  if (!payload) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="story_order">
        <p className="ppg-state-line" role="alert">
          {t('itemUnavailable')}
        </p>
      </div>
    )
  }

  const slotByKey = new Map(payload.slots.map((slot) => [slot.key, slot]))
  const cardByKey = new Map(payload.cards.map((card) => [card.key, card]))
  const trayCards = scrambleCards(payload.cards, item.order_index, payload.scene_title_th)
  const usedCards = new Set(
    Object.entries(assignments)
      .filter(([slotKey]) => slotKeySet.has(slotKey))
      .map(([, cardKey]) => cardKey),
  )
  const selectedCardOption = selectedCard ? cardByKey.get(selectedCard) : undefined
  const hasAnyAssignment = Object.keys(assignments).length > 0

  const emit = (next: Record<string, string>) => {
    onChange(formatStoryOrderAnswer(next))
  }

  const assignCard = (slotKey: string, cardKey: string) => {
    const slot = slotByKey.get(slotKey)
    const card = cardByKey.get(cardKey)
    if (!slot || !card) return
    if (assignments[slotKey] === cardKey) return
    const next: Record<string, string> = {}
    for (const [existingSlot, existingCard] of Object.entries(assignments)) {
      if (existingSlot !== slotKey && existingCard !== cardKey) {
        next[existingSlot] = existingCard
      }
    }
    next[slotKey] = cardKey
    setAssignments(next)
    emit(next)
    setAnnouncement(tRaw('storyAssigned', { card: card.text_th, slot: slot.label_th }))
  }

  const clearSlot = (slotKey: string) => {
    const slot = slotByKey.get(slotKey)
    if (!slot || !assignments[slotKey]) return
    const next = { ...assignments }
    delete next[slotKey]
    setAssignments(next)
    emit(next)
    setAnnouncement(tRaw('storyCleared', { slot: slot.label_th }))
  }

  const clearAll = () => {
    if (disabled || !hasAnyAssignment) return
    setAssignments({})
    setSelectedCard(null)
    emit({})
    setAnnouncement(t('storyClearedAll'))
  }

  const focusFirstAvailableSlot = () => {
    if (!payload) return
    const preferred =
      payload.slots.find((slot) => !assignments[slot.key]) ?? payload.slots[0]
    if (!preferred) return
    slotRefs.current[preferred.key]?.focus()
  }

  const selectCard = (cardKey: string, focusSlot: boolean) => {
    if (disabled) return
    const card = cardByKey.get(cardKey)
    if (!card || usedCards.has(cardKey)) return
    if (selectedCard === cardKey) {
      setSelectedCard(null)
      setAnnouncement(t('selectionCleared'))
      return
    }
    setSelectedCard(cardKey)
    setAnnouncement(tRaw('storyCardSelected', { card: card.text_th }))
    if (focusSlot) focusFirstAvailableSlot()
  }

  const handleCardClick = (cardKey: string) => {
    selectCard(cardKey, false)
  }

  const handleCardKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    cardKey: string,
  ) => {
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
    if (disabled || usedCards.has(cardKey)) return
    event.preventDefault()
    if (event.repeat) return
    selectCard(cardKey, true)
  }

  const handleSlotClick = (slotKey: string) => {
    if (disabled) return
    const selected = selectedCard ? cardByKey.get(selectedCard) : undefined
    if (selected) {
      assignCard(slotKey, selected.key)
      setSelectedCard(null)
      return
    }
    if (assignments[slotKey]) clearSlot(slotKey)
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, cardKey: string) => {
    if (disabled || usedCards.has(cardKey)) return
    dragCardRef.current = cardKey
    setSelectedCard(cardKey)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy'
      try {
        event.dataTransfer.setData('text/plain', cardKey)
      } catch {
        // Some browsers restrict custom drag payloads; state fallback still works.
      }
    }
  }

  const handleDragEnd = () => {
    dragCardRef.current = null
    setDragOverSlot(null)
    setSelectedCard(null)
  }

  const handleDragOver = (event: DragEvent<HTMLButtonElement>, slotKey: string) => {
    if (disabled) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    if (dragOverSlot !== slotKey) setDragOverSlot(slotKey)
  }

  const handleDragLeave = (slotKey: string) => {
    if (dragOverSlot === slotKey) setDragOverSlot(null)
  }

  const handleDrop = (event: DragEvent<HTMLButtonElement>, slotKey: string) => {
    if (disabled) return
    event.preventDefault()
    let dropped = ''
    try {
      dropped = event.dataTransfer?.getData('text/plain') ?? ''
    } catch {
      dropped = ''
    }
    const cardKey = dropped.trim() || dragCardRef.current || selectedCard || ''
    setDragOverSlot(null)
    dragCardRef.current = null
    if (cardKey && cardByKey.has(cardKey)) {
      assignCard(slotKey, cardKey)
      setSelectedCard(null)
    }
  }

  const hintId = `${idPrefix}-story-hint`

  return (
    <div className="ppg-game-item" data-ppg-game-template="story_order">
      <p className="ppg-game-prompt">{item.prompt_th}</p>
      <div className="ppg-game-story" data-ppg-story-order="true">
        <div
          className="ppg-game-story-scene"
          role="group"
          aria-label={t('storySceneLabel')}
          data-ppg-story-scene="true"
        >
          <p className="ppg-game-story-scene-kicker">
            <span aria-hidden="true">
              <Icon name="book" size={14} />
            </span>{' '}
            {t('storySceneLabel')}
          </p>
          <p className="ppg-game-story-scene-title" data-ppg-story-scene-title="true">
            {payload.scene_title_th}
          </p>
        </div>

        <div
          className="ppg-game-story-board"
          role="group"
          aria-label={t('storySlotsLabel')}
          data-ppg-story-slots="true"
        >
          <ol className="ppg-game-story-slots" role="list">
            {payload.slots.map((slot, index) => {
              const assignedCard = assignments[slot.key]
                ? cardByKey.get(assignments[slot.key])
                : undefined
              const slotLabel = assignedCard
                ? selectedCardOption
                  ? tRaw('storySlotReplaceAria', {
                      slot: slot.label_th,
                      card: assignedCard.text_th,
                      next: selectedCardOption.text_th,
                    })
                  : tRaw('storySlotAssignedAria', {
                      slot: slot.label_th,
                      card: assignedCard.text_th,
                    })
                : selectedCardOption
                  ? tRaw('storySlotPlaceAria', {
                      slot: slot.label_th,
                      card: selectedCardOption.text_th,
                    })
                  : tRaw('storySlotAria', { slot: slot.label_th })
              return (
                <li key={slot.key} className="ppg-game-story-slot-item">
                  <button
                    type="button"
                    id={`${idPrefix}-story-slot-${slot.key}`}
                    ref={(node) => {
                      slotRefs.current[slot.key] = node
                    }}
                    className="ppg-game-story-slot"
                    data-ppg-story-slot={slot.key}
                    data-ppg-story-slot-state={assignedCard ? 'assigned' : 'empty'}
                    data-ppg-story-dragover={dragOverSlot === slot.key ? 'true' : undefined}
                    data-ppg-story-zone-selected={selectedCard ? 'true' : undefined}
                    aria-label={slotLabel}
                    onClick={() => handleSlotClick(slot.key)}
                    onDragOver={(event) => handleDragOver(event, slot.key)}
                    onDragLeave={() => handleDragLeave(slot.key)}
                    onDrop={(event) => handleDrop(event, slot.key)}
                    disabled={disabled}
                  >
                    <span className="ppg-game-story-slot-index" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className="ppg-game-story-slot-body">
                      <span className="ppg-game-story-slot-label">{slot.label_th}</span>
                      {assignedCard ? (
                        <span
                          className="ppg-game-story-slot-chip"
                          data-ppg-story-chip={assignedCard.key}
                        >
                          <span className="ppg-game-story-slot-chip-label">
                            {assignedCard.text_th}
                          </span>
                          <span className="ppg-game-story-slot-clear">
                            {selectedCardOption
                              ? tRaw('storySlotReplaceHint', {
                                  card: selectedCardOption.text_th,
                                })
                              : t('storySlotClearHint')}
                          </span>
                        </span>
                      ) : (
                        <span className="ppg-game-story-slot-hint">
                          {selectedCardOption
                            ? tRaw('storySlotPlaceHint', {
                                card: selectedCardOption.text_th,
                              })
                            : t('storySlotDropHint')}
                        </span>
                      )}
                    </span>
                    <span className="ppg-game-story-slot-pin" aria-hidden="true">
                      <Icon name={assignedCard ? 'check' : 'target'} size={16} />
                    </span>
                  </button>
                  {index < payload.slots.length - 1 ? (
                    <span
                      className="ppg-game-story-arrow"
                      aria-hidden="true"
                      data-ppg-story-arrow="true"
                    >
                      {'\u2193'}
                    </span>
                  ) : null}
                </li>
              )
            })}
          </ol>
        </div>

        <div
          className="ppg-game-story-tray"
          role="group"
          aria-label={t('storyCardsLabel')}
          aria-describedby={hintId}
          data-ppg-story-cards="true"
        >
          <p id={hintId} className="ppg-game-hint">
            {t('storyHint')}
          </p>
          <ul className="ppg-game-story-cards" role="list">
            {trayCards.map((card) => {
              const used = usedCards.has(card.key)
              const selected = selectedCard === card.key && !used
              return (
                <li key={card.key} className="ppg-game-story-card-item">
                  <button
                    type="button"
                    id={`${idPrefix}-story-card-${card.key}`}
                    className="ppg-game-story-card"
                    data-ppg-story-card={card.key}
                    data-ppg-story-card-state={used ? 'used' : selected ? 'selected' : 'available'}
                    aria-pressed={selected}
                    aria-label={
                      used
                        ? tRaw('storyCardUsedAria', { card: card.text_th })
                        : tRaw('storyCardAria', { card: card.text_th })
                    }
                    draggable={!disabled && !used}
                    onDragStart={(event) => handleDragStart(event, card.key)}
                    onDragEnd={handleDragEnd}
                    onKeyDown={(event) => handleCardKeyDown(event, card.key)}
                    onClick={() => handleCardClick(card.key)}
                    disabled={Boolean(disabled) || used}
                  >
                    <span className="ppg-game-story-card-icon" aria-hidden="true">
                      <Icon name={used ? 'check' : 'book'} size={16} />
                    </span>
                    <span className="ppg-game-story-card-text">{card.text_th}</span>
                    {used ? (
                      <span className="ppg-game-story-card-badge">{t('storyUsedBadge')}</span>
                    ) : selected ? (
                      <span className="ppg-game-story-card-mark" aria-hidden="true">
                        <Icon name="check" size={14} />
                      </span>
                    ) : null}
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="ppg-game-story-actions">
            <button
              type="button"
              className="ppg-game-story-clear"
              data-ppg-story-clear="true"
              onClick={clearAll}
              disabled={disabled || !hasAnyAssignment}
            >
              <span aria-hidden="true">
                <Icon name="refresh" size={14} />
              </span>{' '}
              {t('storyClearAll')}
            </button>
          </div>
        </div>
      </div>
      <p className="ppg-game-sr-only" role="status" aria-live="polite" data-ppg-story-live="true">
        {announcement}
      </p>
    </div>
  )
}
