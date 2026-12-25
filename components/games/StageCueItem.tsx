'use client'

import { useEffect, useRef, useState, type DragEvent } from 'react'

import { useTranslations } from 'next-intl'

import {
  formatStageCueAnswer,
  gameStageCuePayload,
  parseStageCueAnswer,
  type StageCueCueOption,
  type StageCueObject,
  type StageCuePayload,
  type StageCueSlot,
} from '../../lib/games'
import { Icon } from '../Icon'
import type { GameTemplateItemProps } from './itemTypes'

const STEP_MS = 900

interface PreviewStep {
  slot: StageCueSlot
  cue: StageCueCueOption
  object: StageCueObject
}

function readAssignments(
  value: string | undefined,
  slotKeys: Set<string>,
  cueKeys: Set<string>,
): Record<string, string> {
  if (!value) return {}
  const parsed = parseStageCueAnswer(value)
  const assignments: Record<string, string> = {}
  for (const [slotKey, cueKey] of Object.entries(parsed)) {
    if (slotKeys.has(slotKey) && cueKeys.has(cueKey)) assignments[slotKey] = cueKey
  }
  return assignments
}

function buildPreviewSteps(
  payload: StageCuePayload,
  assignments: Record<string, string>,
): PreviewStep[] {
  const cueByKey = new Map(payload.cueOptions.map((cue) => [cue.key, cue]))
  const objectByKey = new Map(payload.scene.objects.map((object) => [object.key, object]))
  const steps: PreviewStep[] = []
  payload.slots.forEach((slot) => {
    const cueKey = assignments[slot.key]
    const cue = cueKey ? cueByKey.get(cueKey) : undefined
    if (!cue) return
    const object = objectByKey.get(slot.object_key)
    if (!object) return
    steps.push({ slot, cue, object })
  })
  return steps
}

/**
 * Stage Cue template (GAME-04 interactive redesign).
 *
 * A stage preview shows the scene title and objects; a three-beat timeline
 * holds the labelled cue slots and a cue palette offers draggable/tappable
 * cue cards (label + effect). Select a cue then tap a slot, or drag the card
 * onto a slot; tapping an assigned slot with no cue selected clears it. Every
 * assign/clear emits the canonical (possibly partial) `s1=<cue>|...` draft
 * (empty -> '') so Prev/Next keeps partial progress; the player gates submit
 * on `isGameAnswerComplete`. Play Preview animates the scene object named by
 * each slot's `object_key` with the assigned CSS effect keyframes, announces
 * each beat (slot, cue, effect label, object label) through a polite live
 * region, keeps focus on the non-disabled Play button while playing (a guard
 * ignores re-clicks), resets when finished and can be replayed; timers are
 * cleaned up on unmount and on assignment changes.
 */
export function StageCueItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const payload = gameStageCuePayload(item.payload)

  const slotKeys = new Set(payload?.slots.map((slot) => slot.key) ?? [])
  const cueKeys = new Set(payload?.cueOptions.map((cue) => cue.key) ?? [])
  const [assignments, setAssignments] = useState<Record<string, string>>(() =>
    readAssignments(value, slotKeys, cueKeys),
  )
  const [selectedCue, setSelectedCue] = useState<string | null>(null)
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null)
  const [activeStep, setActiveStep] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [playedOnce, setPlayedOnce] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([])
  const dragCueRef = useRef<string | null>(null)
  const previewRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) clearTimeout(id)
      timersRef.current = []
    }
  }, [])

  if (!payload) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="stage_cue">
        <p className="ppg-state-line" role="alert">
          {t('itemUnavailable')}
        </p>
      </div>
    )
  }

  const slotByKey = new Map(payload.slots.map((slot) => [slot.key, slot]))
  const cueByKey = new Map(payload.cueOptions.map((cue) => [cue.key, cue]))
  const previewSteps = buildPreviewSteps(payload, assignments)
  const effectLabel = (cue: StageCueCueOption) => tRaw(`stageEffect.${cue.effect}`)

  const clearTimers = () => {
    for (const id of timersRef.current) clearTimeout(id)
    timersRef.current = []
  }

  const stopPreview = () => {
    clearTimers()
    setPlaying(false)
    setActiveStep(-1)
  }

  const emit = (next: Record<string, string>) => {
    onChange(formatStageCueAnswer(next))
  }

  const assignCue = (slotKey: string, cueKey: string) => {
    const slot = slotByKey.get(slotKey)
    const cue = cueByKey.get(cueKey)
    if (!slot || !cue) return
    stopPreview()
    const next = { ...assignments, [slotKey]: cueKey }
    setAssignments(next)
    emit(next)
    setAnnouncement(
      tRaw('stageCueAssigned', {
        cue: cue.label_th,
        effect: effectLabel(cue),
        slot: slot.label_th,
      }),
    )
  }

  const clearSlot = (slotKey: string) => {
    const slot = slotByKey.get(slotKey)
    if (!slot || !assignments[slotKey]) return
    stopPreview()
    const next = { ...assignments }
    delete next[slotKey]
    setAssignments(next)
    emit(next)
    setAnnouncement(tRaw('stageCueCleared', { slot: slot.label_th }))
  }

  const handleCueClick = (cueKey: string) => {
    if (disabled) return
    const cue = cueByKey.get(cueKey)
    if (!cue) return
    if (selectedCue === cueKey) {
      setSelectedCue(null)
      setAnnouncement(t('selectionCleared'))
      return
    }
    setSelectedCue(cueKey)
    setAnnouncement(
      tRaw('stageCueSelected', { cue: cue.label_th, effect: effectLabel(cue) }),
    )
  }

  const handleSlotClick = (slotKey: string) => {
    if (disabled) return
    const selected = selectedCue ? cueByKey.get(selectedCue) : undefined
    if (selected) {
      assignCue(slotKey, selected.key)
      setSelectedCue(null)
      return
    }
    if (assignments[slotKey]) clearSlot(slotKey)
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, cueKey: string) => {
    if (disabled) return
    dragCueRef.current = cueKey
    setSelectedCue(cueKey)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy'
      try {
        event.dataTransfer.setData('text/plain', cueKey)
      } catch {
        // Some browsers restrict custom drag payloads; state fallback still works.
      }
    }
  }

  const handleDragEnd = () => {
    dragCueRef.current = null
    setDragOverSlot(null)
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
    const cueKey = dropped.trim() || dragCueRef.current || selectedCue || ''
    setDragOverSlot(null)
    dragCueRef.current = null
    if (cueKey && cueByKey.has(cueKey)) {
      assignCue(slotKey, cueKey)
      setSelectedCue(null)
    }
  }

  const playPreview = () => {
    // Guard (not disabled state) prevents double-play so focus stays on the
    // Play button while the preview runs; aria-busy + label carry the state.
    if (disabled || playing) return
    const steps = buildPreviewSteps(payload, assignments)
    if (steps.length === 0) return
    clearTimers()
    setPlaying(true)
    setPlayedOnce(true)
    setActiveStep(0)
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    try {
      previewRef.current?.scrollIntoView?.({
        block: 'start',
        behavior: reduceMotion ? 'auto' : 'smooth',
      })
    } catch {
      // Older/inert environments may not implement scrollIntoView.
    }
    const announceStep = (step: PreviewStep) =>
      tRaw('stagePlayStep', {
        slot: step.slot.label_th,
        cue: step.cue.label_th,
        effect: effectLabel(step.cue),
        object: step.object.label_th,
      })
    const first = steps[0]
    setAnnouncement(announceStep(first))
    steps.forEach((step, index) => {
      if (index === 0) return
      const timer = setTimeout(() => {
        setActiveStep(index)
        setAnnouncement(announceStep(step))
      }, index * STEP_MS)
      timersRef.current.push(timer)
    })
    const doneTimer = setTimeout(() => {
      timersRef.current = []
      setPlaying(false)
      setActiveStep(-1)
      setAnnouncement(t('stagePlayDone'))
    }, steps.length * STEP_MS)
    timersRef.current.push(doneTimer)
  }

  const objectEffects = new Map<string, StageCueCueOption['effect']>()
  let currentStepObjectKey: string | null = null
  if (playing && activeStep >= 0) {
    for (let index = 0; index <= activeStep && index < previewSteps.length; index += 1) {
      const step = previewSteps[index]
      objectEffects.set(step.object.key, step.cue.effect)
    }
    currentStepObjectKey = previewSteps[activeStep]?.object.key ?? null
  }

  const canPlay = !disabled && previewSteps.length > 0
  const selectedCueOption = selectedCue ? cueByKey.get(selectedCue) : undefined
  const playHintId = `${idPrefix}-stage-play-hint`
  const cueHintId = `${idPrefix}-stage-cue-hint`

  return (
    <div className="ppg-game-item" data-ppg-game-template="stage_cue">
      <p className="ppg-game-prompt">{item.prompt_th}</p>
      <div className="ppg-game-stage">
        <div className="ppg-game-stage-main">
          <div className="ppg-game-stage-controls">
            <button
              type="button"
              className="ppg-game-btn ppg-game-btn-primary ppg-game-stage-play"
              data-ppg-stage-play="true"
              onClick={playPreview}
              disabled={!canPlay}
              aria-describedby={previewSteps.length === 0 ? playHintId : undefined}
              aria-busy={playing ? 'true' : undefined}
            >
              <span aria-hidden="true">
                <Icon name={playing ? 'refresh' : 'play'} size={14} />
              </span>{' '}
              {playing
                ? t('stagePlaying')
                : playedOnce
                  ? t('stagePlayAgain')
                  : t('stagePlayPreview')}
            </button>
            {previewSteps.length === 0 ? (
              <p id={playHintId} className="ppg-game-hint">
                {t('stagePlayHint')}
              </p>
            ) : null}
          </div>
          <div
            ref={previewRef}
            className="ppg-game-stage-preview"
            role="group"
            aria-label={t('stagePreviewLabel')}
            data-ppg-stage-preview="true"
            data-ppg-stage-playing={playing ? 'true' : 'false'}
            tabIndex={-1}
          >
          <p className="ppg-game-stage-scene-title">{payload.scene.title_th}</p>
          <ul className="ppg-game-stage-objects" role="list">
            {payload.scene.objects.map((object) => {
              const effect = objectEffects.get(object.key)
              const current = currentStepObjectKey === object.key
              return (
                <li
                  key={object.key}
                  className={
                    effect
                      ? `ppg-game-stage-object ppg-game-effect-${effect}`
                      : 'ppg-game-stage-object'
                  }
                  data-ppg-stage-object={object.key}
                  data-ppg-stage-effect={effect ?? undefined}
                  data-ppg-stage-current={current ? 'true' : undefined}
                >
                  <span className="ppg-game-stage-object-dot" aria-hidden="true" />
                  <span className="ppg-game-stage-object-label">{object.label_th}</span>
                </li>
              )
            })}
          </ul>
          <p className="ppg-game-hint ppg-game-stage-preview-hint">{t('stagePreviewHint')}</p>
          </div>
        </div>

        <div
          className="ppg-game-stage-timeline-wrap"
          role="group"
          aria-label={t('stageTimelineLabel')}
          data-ppg-stage-timeline="true"
        >
          <p className="ppg-game-chart-section-label">{t('stageTimelineLabel')}</p>
          <ol className="ppg-game-stage-timeline" role="list">
            {payload.slots.map((slot, index) => {
              const assignedCue = assignments[slot.key]
                ? cueByKey.get(assignments[slot.key])
                : undefined
              const slotLabel = assignedCue
                ? selectedCueOption
                  ? tRaw('stageSlotReplaceAria', {
                      slot: slot.label_th,
                      cue: assignedCue.label_th,
                      effect: effectLabel(assignedCue),
                      next: selectedCueOption.label_th,
                      nextEffect: effectLabel(selectedCueOption),
                    })
                  : tRaw('stageSlotAssignedAria', {
                      slot: slot.label_th,
                      cue: assignedCue.label_th,
                      effect: effectLabel(assignedCue),
                    })
                : selectedCueOption
                  ? tRaw('stageSlotPlaceAria', {
                      slot: slot.label_th,
                      cue: selectedCueOption.label_th,
                    })
                  : tRaw('stageSlotAria', { slot: slot.label_th })
              return (
                <li key={slot.key} className="ppg-game-stage-slot-item">
                  <button
                    type="button"
                    id={`${idPrefix}-stage-slot-${slot.key}`}
                    className="ppg-game-stage-slot"
                    data-ppg-stage-slot={slot.key}
                    data-ppg-stage-slot-state={assignedCue ? 'assigned' : 'empty'}
                    data-ppg-zone-dragover={dragOverSlot === slot.key ? 'true' : undefined}
                    data-ppg-zone-selected={selectedCue ? 'true' : undefined}
                    aria-label={slotLabel}
                    onClick={() => handleSlotClick(slot.key)}
                    onDragOver={(event) => handleDragOver(event, slot.key)}
                    onDragLeave={() => handleDragLeave(slot.key)}
                    onDrop={(event) => handleDrop(event, slot.key)}
                    disabled={disabled}
                  >
                    <span className="ppg-game-stage-slot-key" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className="ppg-game-stage-slot-label">{slot.label_th}</span>
                    {assignedCue ? (
                      <span
                        className="ppg-game-stage-slot-chip"
                        data-ppg-stage-slot-chip={assignedCue.key}
                      >
                        <span className="ppg-game-stage-slot-chip-label">
                          {assignedCue.label_th}
                        </span>
                        <span className="ppg-game-stage-effect-badge">
                          {effectLabel(assignedCue)}
                        </span>
                        <span className="ppg-game-stage-slot-clear">
                          {selectedCueOption
                            ? tRaw('stageSlotReplaceHint', { cue: selectedCueOption.label_th })
                            : t('stageSlotClearHint')}
                        </span>
                      </span>
                    ) : (
                      <span className="ppg-game-stage-slot-hint">
                        {t('stageSlotEmpty')} {'\u00b7'}{' '}
                        {selectedCueOption
                          ? tRaw('stageSlotPlaceHint', { cue: selectedCueOption.label_th })
                          : t('stageSlotDropHint')}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ol>
        </div>

        <div
          className="ppg-game-stage-cue-palette"
          role="group"
          aria-label={t('stageCuePaletteLabel')}
          aria-describedby={cueHintId}
          data-ppg-stage-palette="true"
        >
          <p id={cueHintId} className="ppg-game-hint">
            {t('stageCueHint')}
          </p>
          <div className="ppg-game-stage-cues">
            {payload.cueOptions.map((cue) => {
              const selected = selectedCue === cue.key
              return (
                <button
                  key={cue.key}
                  type="button"
                  id={`${idPrefix}-stage-cue-${cue.key}`}
                  className="ppg-game-stage-cue"
                  data-ppg-stage-cue={cue.key}
                  data-ppg-stage-cue-effect={cue.effect}
                  aria-pressed={selected}
                  aria-label={tRaw('stageCueAria', {
                    cue: cue.label_th,
                    effect: effectLabel(cue),
                  })}
                  draggable={!disabled}
                  onDragStart={(event) => handleDragStart(event, cue.key)}
                  onDragEnd={handleDragEnd}
                  onClick={() => handleCueClick(cue.key)}
                  disabled={disabled}
                >
                  <span className="ppg-game-stage-cue-grip" aria-hidden="true">
                    <Icon name="sliders" size={14} />
                  </span>
                  <span className="ppg-game-stage-cue-label">{cue.label_th}</span>
                  <span className="ppg-game-stage-effect-badge">{effectLabel(cue)}</span>
                  {selected ? (
                    <span className="ppg-game-stage-cue-mark" aria-hidden="true">
                      <Icon name="check" size={14} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

      </div>
      <p className="ppg-game-sr-only" role="status" aria-live="polite" data-ppg-stage-live="true">
        {announcement}
      </p>
    </div>
  )
}
