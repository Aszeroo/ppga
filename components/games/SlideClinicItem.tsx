'use client'

import { useRef, useState, type DragEvent } from 'react'

import { useTranslations } from 'next-intl'

import {
  formatSlideClinicAnswer,
  gameSlideClinicPayload,
  parseSlideClinicAnswer,
} from '../../lib/games'
import { Icon } from '../Icon'
import type { GameTemplateItemProps } from './itemTypes'

function readAssignments(
  value: string | undefined,
  zoneKeys: Set<string>,
  toolKeys: Set<string>,
): Record<string, string> {
  if (!value) return {}
  const parsed = parseSlideClinicAnswer(value)
  const assignments: Record<string, string> = {}
  for (const [zoneKey, toolKey] of Object.entries(parsed)) {
    if (zoneKeys.has(zoneKey) && toolKeys.has(toolKey)) assignments[zoneKey] = toolKey
  }
  return assignments
}

/**
 * Slide Clinic template (GAME-04 interactive redesign).
 *
 * A mock slide frame carries two pulsing problem zones; the tool palette
 * offers 4-5 draggable/tappable tool cards. Select a tool (visible pressed
 * state) then tap a zone, or drag the tool card onto a zone. Tapping an
 * assigned zone with no tool selected clears it. Every assign/clear emits the
 * canonical (possibly partial) `z1=<tool>|z2=<tool>` draft (empty -> '') so
 * the player keeps partial progress across Prev/Next; the player gates submit
 * on `isGameAnswerComplete`, not on this component.
 */
export function SlideClinicItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const payload = gameSlideClinicPayload(item.payload)

  const zoneKeys = new Set(payload?.zones.map((zone) => zone.key) ?? [])
  const toolKeys = new Set(payload?.tools.map((tool) => tool.key) ?? [])
  const [assignments, setAssignments] = useState<Record<string, string>>(() =>
    readAssignments(value, zoneKeys, toolKeys),
  )
  const [selectedTool, setSelectedTool] = useState<string | null>(null)
  const [dragOverZone, setDragOverZone] = useState<string | null>(null)
  const dragToolRef = useRef<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  if (!payload) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="slide_clinic">
        <p className="ppg-state-line" role="alert">
          {t('itemUnavailable')}
        </p>
      </div>
    )
  }

  const zoneByKey = new Map(payload.zones.map((zone) => [zone.key, zone]))
  const toolByKey = new Map(payload.tools.map((tool) => [tool.key, tool]))
  const selectedToolOption = selectedTool ? toolByKey.get(selectedTool) : undefined

  const emit = (next: Record<string, string>) => {
    onChange(formatSlideClinicAnswer(next))
  }

  const assignTool = (zoneKey: string, toolKey: string) => {
    const zone = zoneByKey.get(zoneKey)
    const tool = toolByKey.get(toolKey)
    if (!zone || !tool) return
    const next = { ...assignments, [zoneKey]: toolKey }
    setAssignments(next)
    emit(next)
    setAnnouncement(tRaw('slideAssigned', { tool: tool.label_th, zone: zone.label_th }))
  }

  const clearZone = (zoneKey: string) => {
    const zone = zoneByKey.get(zoneKey)
    if (!zone || !assignments[zoneKey]) return
    const next = { ...assignments }
    delete next[zoneKey]
    setAssignments(next)
    emit(next)
    setAnnouncement(tRaw('slideCleared', { zone: zone.label_th }))
  }

  const handleToolClick = (toolKey: string) => {
    if (disabled) return
    const tool = toolByKey.get(toolKey)
    if (!tool) return
    if (selectedTool === toolKey) {
      setSelectedTool(null)
      setAnnouncement(t('selectionCleared'))
      return
    }
    setSelectedTool(toolKey)
    setAnnouncement(tRaw('slideToolSelected', { tool: tool.label_th }))
  }

  const handleZoneClick = (zoneKey: string) => {
    if (disabled) return
    const selected = selectedTool ? toolByKey.get(selectedTool) : undefined
    if (selected) {
      assignTool(zoneKey, selected.key)
      setSelectedTool(null)
      return
    }
    if (assignments[zoneKey]) clearZone(zoneKey)
  }

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, toolKey: string) => {
    if (disabled) return
    dragToolRef.current = toolKey
    setSelectedTool(toolKey)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy'
      try {
        event.dataTransfer.setData('text/plain', toolKey)
      } catch {
        // Some browsers restrict custom drag payloads; state fallback still works.
      }
    }
  }

  const handleDragEnd = () => {
    dragToolRef.current = null
    setDragOverZone(null)
  }

  const handleDragOver = (event: DragEvent<HTMLButtonElement>, zoneKey: string) => {
    if (disabled) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    if (dragOverZone !== zoneKey) setDragOverZone(zoneKey)
  }

  const handleDragLeave = (zoneKey: string) => {
    if (dragOverZone === zoneKey) setDragOverZone(null)
  }

  const handleDrop = (event: DragEvent<HTMLButtonElement>, zoneKey: string) => {
    if (disabled) return
    event.preventDefault()
    let dropped = ''
    try {
      dropped = event.dataTransfer?.getData('text/plain') ?? ''
    } catch {
      dropped = ''
    }
    const toolKey = dropped.trim() || dragToolRef.current || selectedTool || ''
    setDragOverZone(null)
    dragToolRef.current = null
    if (toolKey && toolByKey.has(toolKey)) {
      assignTool(zoneKey, toolKey)
      setSelectedTool(null)
    }
  }

  const hintId = `${idPrefix}-slide-tool-hint`

  return (
    <div className="ppg-game-item" data-ppg-game-template="slide_clinic">
      <p className="ppg-game-prompt">{item.prompt_th}</p>
      <div className="ppg-game-slide-clinic">
        <div
          className="ppg-game-slide-frame"
          role="group"
          aria-label={t('mockSlideLabel')}
          data-ppg-slide-frame="true"
        >
          <p className="ppg-game-slide-kicker">{t('mockSlideLabel')}</p>
          <p className="ppg-game-slide-title">{payload.slide.title_th}</p>
          <ul className="ppg-game-slide-lines">
            {payload.slide.lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
          <div
            className="ppg-game-slide-zones"
            role="group"
            aria-label={t('slideZonesLabel')}
            data-ppg-slide-zones="true"
          >
            {payload.zones.map((zone) => {
              const assignedTool = assignments[zone.key]
                ? toolByKey.get(assignments[zone.key])
                : undefined
              const zoneLabel = assignedTool
                ? selectedToolOption
                  ? tRaw('slideZoneReplaceAria', {
                      zone: zone.label_th,
                      tool: assignedTool.label_th,
                      next: selectedToolOption.label_th,
                    })
                  : tRaw('slideZoneAssignedAria', {
                      zone: zone.label_th,
                      tool: assignedTool.label_th,
                    })
                : selectedToolOption
                  ? tRaw('slideZonePlaceAria', {
                      zone: zone.label_th,
                      tool: selectedToolOption.label_th,
                    })
                  : tRaw('slideZoneAria', { zone: zone.label_th })
              return (
                <button
                  key={zone.key}
                  type="button"
                  id={`${idPrefix}-slide-zone-${zone.key}`}
                  className="ppg-game-slide-zone"
                  data-ppg-slide-zone={zone.key}
                  data-ppg-zone-state={assignedTool ? 'assigned' : 'empty'}
                  data-ppg-zone-dragover={dragOverZone === zone.key ? 'true' : undefined}
                  data-ppg-zone-selected={selectedTool ? 'true' : undefined}
                  aria-label={zoneLabel}
                  onClick={() => handleZoneClick(zone.key)}
                  onDragOver={(event) => handleDragOver(event, zone.key)}
                  onDragLeave={() => handleDragLeave(zone.key)}
                  onDrop={(event) => handleDrop(event, zone.key)}
                  disabled={disabled}
                >
                  <span className="ppg-game-slide-zone-pin" aria-hidden="true">
                    <Icon name={assignedTool ? 'check' : 'target'} size={16} />
                  </span>
                  <span className="ppg-game-slide-zone-label">{zone.label_th}</span>
                  {assignedTool ? (
                    <span className="ppg-game-slide-zone-chip" data-ppg-zone-chip={assignedTool.key}>
                      <span className="ppg-game-slide-zone-chip-label">{assignedTool.label_th}</span>
                      <span className="ppg-game-slide-zone-clear">
                        {selectedToolOption
                          ? tRaw('slideZoneReplaceHint', { tool: selectedToolOption.label_th })
                          : t('slideZoneClearHint')}
                      </span>
                    </span>
                  ) : (
                    <span className="ppg-game-slide-zone-hint">
                      {selectedToolOption
                        ? tRaw('slideZonePlaceHint', { tool: selectedToolOption.label_th })
                        : t('slideZoneDropHint')}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
        <div
          className="ppg-game-slide-toolbox"
          role="group"
          aria-label={t('slideToolboxLabel')}
          aria-describedby={hintId}
          data-ppg-slide-toolbox="true"
        >
          <p id={hintId} className="ppg-game-hint">
            {t('slideToolHint')}
          </p>
          <div className="ppg-game-slide-tools">
            {payload.tools.map((tool) => {
              const selected = selectedTool === tool.key
              return (
                <button
                  key={tool.key}
                  type="button"
                  id={`${idPrefix}-slide-tool-${tool.key}`}
                  className="ppg-game-slide-tool"
                  data-ppg-slide-tool={tool.key}
                  aria-pressed={selected}
                  aria-label={tRaw('slideToolAria', { tool: tool.label_th })}
                  draggable={!disabled}
                  onDragStart={(event) => handleDragStart(event, tool.key)}
                  onDragEnd={handleDragEnd}
                  onClick={() => handleToolClick(tool.key)}
                  disabled={disabled}
                >
                  <span className="ppg-game-slide-tool-grip" aria-hidden="true">
                    <Icon name="palette" size={14} />
                  </span>
                  <span className="ppg-game-slide-tool-label">{tool.label_th}</span>
                  {selected ? (
                    <span className="ppg-game-slide-tool-mark" aria-hidden="true">
                      <Icon name="check" size={14} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <p className="ppg-game-sr-only" role="status" aria-live="polite" data-ppg-slide-live="true">
        {announcement}
      </p>
    </div>
  )
}
