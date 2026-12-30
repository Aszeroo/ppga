'use client'

import { useState, type ReactNode } from 'react'

import { useTranslations } from 'next-intl'

import {
  formatHotspotAnswer,
  gameHotspotPayload,
  parseHotspotAnswer,
  type Hotspot,
  type HotspotGroup,
  type HotspotPayload,
} from '../../lib/games'
import { Icon } from '../Icon'
import type { GameTemplateItemProps } from './itemTypes'

const SURFACE_LABEL_KEYS: Record<string, string> = {
  ribbon: 'hotspotSurfaceRibbon',
  smartart: 'hotspotSurfaceSmartart',
  table: 'hotspotSurfaceTable',
  delivery: 'hotspotSurfaceDelivery',
  fallback: 'hotspotSurfaceFallback',
}

const SURFACE_ROOT_LABEL_KEYS: Record<string, string> = {
  ribbon: 'hotspotRibbonLabel',
  smartart: 'hotspotSmartartLabel',
  table: 'hotspotTableLabel',
  delivery: 'hotspotDeliveryLabel',
  fallback: 'hotspotFallbackLabel',
}

/** Small inline vector glyph keyed by hotspot key, with a generic fallback.
 * Presentation only (`aria-hidden`); the payload label always names the
 * control. Colours resolve `currentColor` so the token-only rules apply. */
function HotspotGlyph({ hotspotKey }: { hotspotKey: string }) {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  let shape: ReactNode
  if (hotspotKey === 'list' || hotspotKey === 'new_slide' || hotspotKey === 'notes_page') {
    shape = (
      <>
        <rect x="5" y="4" width="22" height="16" rx="2" {...stroke} />
        <path d="M9 8h6M9 12h14M9 16h10" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'process' || hotspotKey === 'from_current' || hotspotKey === 'from_beginning') {
    shape = (
      <>
        <rect x="3" y="7" width="8" height="10" rx="1" {...stroke} />
        <rect x="13" y="7" width="8" height="10" rx="1" {...stroke} />
        <path d="M23 12h6M26 8l4 4-4 4" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'cycle' || hotspotKey === 'rehearse' || hotspotKey === 'rehearse_timer') {
    shape = (
      <>
        <circle cx="16" cy="12" r="8" {...stroke} />
        <path d="M16 7v5l4 2M25 5l-3 4M7 19l3-4" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'hierarchy' || hotspotKey === 'smartart') {
    shape = (
      <>
        <rect x="12" y="3" width="8" height="5" rx="1" {...stroke} />
        <rect x="3" y="16" width="8" height="5" rx="1" {...stroke} />
        <rect x="21" y="16" width="8" height="5" rx="1" {...stroke} />
        <path d="M16 8v4M7 16v-4h18v4" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'relationship') {
    shape = (
      <>
        <circle cx="12" cy="12" r="6" {...stroke} />
        <circle cx="20" cy="12" r="6" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'matrix' || hotspotKey === 'table' || hotspotKey === 'slide_sorter') {
    shape = (
      <>
        <rect x="4" y="4" width="24" height="16" rx="1" {...stroke} />
        <path d="M12 4v16M20 4v16M4 12h24" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'pyramid') {
    shape = (
      <>
        <path d="M16 3l12 17H4z" {...stroke} />
        <path d="M16 10l6 10H10z" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'pictures' || hotspotKey === 'image') {
    shape = (
      <>
        <rect x="4" y="5" width="24" height="15" rx="2" {...stroke} />
        <circle cx="11" cy="10" r="2" {...stroke} />
        <path d="M6 18l7-6 5 4 4-3 4 4" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'chart') {
    shape = (
      <>
        <path d="M5 20V11M12 20V6M19 20v-6M26 20V9" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'normal' || hotspotKey === 'reading_view') {
    shape = (
      <>
        <rect x="4" y="4" width="24" height="16" rx="2" {...stroke} />
        <path d="M4 9h24M9 13h14M9 16h9" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'slide_show' || hotspotKey === 'presenter_view') {
    shape = (
      <>
        <rect x="3" y="5" width="26" height="14" rx="2" {...stroke} />
        <path d="M16 8l6 4-6 4zM12 22h8M16 19v3" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'key_f5' || hotspotKey === 'key_shift_f5') {
    shape = (
      <>
        <rect x="5" y="6" width="22" height="13" rx="2" {...stroke} />
        <path d="M10 11h4M18 11h4M11 15h10" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'setup_show' || hotspotKey === 'sliders') {
    shape = (
      <>
        <path d="M5 7h10M19 7h8M5 17h4M13 17h14" {...stroke} />
        <circle cx="17" cy="7" r="2" {...stroke} />
        <circle cx="11" cy="17" r="2" {...stroke} />
      </>
    )
  } else if (
    hotspotKey === 'slide_master' ||
    hotspotKey === 'handout_master' ||
    hotspotKey === 'notes_master' ||
    hotspotKey === 'layout' ||
    hotspotKey === 'handout' ||
    hotspotKey === 'notes_page'
  ) {
    shape = (
      <>
        <rect x="4" y="4" width="24" height="16" rx="2" {...stroke} />
        <path d="M4 9h24M9 13h6v4H9zM18 13h6M18 16h4" {...stroke} />
      </>
    )
  } else if (
    hotspotKey === 'new_file' ||
    hotspotKey === 'save_file' ||
    hotspotKey === 'save_as' ||
    hotspotKey === 'open_file' ||
    hotspotKey === 'close_file' ||
    hotspotKey === 'recent' ||
    hotspotKey === 'pdf' ||
    hotspotKey === 'pptx' ||
    hotspotKey === 'prepare_handout'
  ) {
    shape = (
      <>
        <path d="M8 4h10l6 6v14H8z" {...stroke} />
        <path d="M18 4v6h6M12 15h8M12 19h6" {...stroke} />
      </>
    )
  } else if (
    hotspotKey === 'video' ||
    hotspotKey === 'link' ||
    hotspotKey === 'share_link' ||
    hotspotKey === 'screen_share'
  ) {
    shape = (
      <>
        <path d="M10 22V10a6 6 0 0112 0v12" {...stroke} />
        <path d="M13 22v-5M19 22v-5M7 14h18" {...stroke} />
      </>
    )
  } else if (hotspotKey === 'title_bar' || hotspotKey === 'menu_bar' || hotspotKey === 'status_bar') {
    shape = (
      <>
        <rect x="4" y="6" width="24" height="12" rx="2" {...stroke} />
        <path d="M4 11h24" {...stroke} />
        <rect x="8" y="13" width="6" height="2" fill="currentColor" />
      </>
    )
  } else if (
    hotspotKey === 'delete_rows' ||
    hotspotKey === 'skip_rehearsal' ||
    hotspotKey === 'close_early' ||
    hotspotKey === 'pause'
  ) {
    shape = (
      <>
        <circle cx="16" cy="12" r="8" {...stroke} />
        <path d="M12 12h8" {...stroke} />
      </>
    )
  } else if (
    hotspotKey === 'header_row' ||
    hotspotKey === 'banded_rows' ||
    hotspotKey === 'first_column' ||
    hotspotKey === 'last_row' ||
    hotspotKey === 'shading' ||
    hotspotKey === 'insert_left' ||
    hotspotKey === 'insert_right'
  ) {
    shape = (
      <>
        <rect x="4" y="4" width="24" height="16" rx="1" {...stroke} />
        <path d="M4 10h24M12 4v16" {...stroke} />
        <rect x="5" y="5" width="6" height="4" fill="currentColor" opacity="0.5" />
      </>
    )
  } else if (hotspotKey === 'merge_cells' || hotspotKey === 'split_cells' || hotspotKey === 'add_shape') {
    shape = (
      <>
        <rect x="4" y="4" width="24" height="16" rx="1" {...stroke} />
        <path d="M16 4v16M4 12h24M16 10l-3-3M16 10l3-3M16 14l-3 3M16 14l3 3" {...stroke} />
      </>
    )
  } else if (
    hotspotKey === 'promote' ||
    hotspotKey === 'demote' ||
    hotspotKey === 'add_after' ||
    hotspotKey === 'text_pane'
  ) {
    shape = (
      <>
        <rect x="10" y="4" width="12" height="6" rx="1" {...stroke} />
        <rect x="4" y="15" width="10" height="5" rx="1" {...stroke} />
        <rect x="18" y="15" width="10" height="5" rx="1" {...stroke} />
        <path d="M16 10v5M9 15v-2h14v2" {...stroke} />
      </>
    )
  } else if (
    hotspotKey === 'speaker_full' ||
    hotspotKey === 'individual_window' ||
    hotspotKey === 'kiosk_full' ||
    hotspotKey === 'using_timings' ||
    hotspotKey === 'manually' ||
    hotspotKey === 'test_equipment'
  ) {
    shape = (
      <>
        <rect x="4" y="4" width="24" height="16" rx="2" {...stroke} />
        <path d="M8 9h8M8 12h14M8 15h10" {...stroke} />
        <path d="M12 22h8M16 20v2" {...stroke} />
      </>
    )
  } else {
    shape = (
      <>
        <rect x="5" y="4" width="9" height="7" rx="1" {...stroke} />
        <rect x="18" y="4" width="9" height="7" rx="1" {...stroke} />
        <rect x="5" y="14" width="9" height="7" rx="1" {...stroke} />
        <rect x="18" y="14" width="9" height="7" rx="1" {...stroke} />
      </>
    )
  }
  return (
    <svg
      className="ppg-game-hotspot-glyph"
      viewBox="0 0 32 24"
      aria-hidden="true"
      focusable="false"
      data-ppg-hotspot-glyph={hotspotKey}
    >
      {shape}
    </svg>
  )
}

function readHotspotPayload(
  raw: unknown,
): { payload: HotspotPayload; surfaceKey: string } | null {
  const parsed = gameHotspotPayload(raw)
  if (parsed) return { payload: parsed, surfaceKey: parsed.surface }
  // Defensive fallback: an otherwise valid payload carrying an unknown surface
  // still renders the grouped fallback grid instead of an unavailable alert.
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>
    if (record.kind === 'hotspot' && typeof record.surface === 'string') {
      const coerced = gameHotspotPayload({ ...record, surface: 'ribbon' })
      if (coerced) {
        return {
          payload: { ...coerced, surface: record.surface as HotspotPayload['surface'] },
          surfaceKey: 'fallback',
        }
      }
    }
  }
  return null
}

/**
 * Hotspot template (GAME-05 chapter games).
 *
 * Renders a single-select interactive surface from the client-safe payload:
 * a mock PowerPoint ribbon (ribbon), SmartArt category/command cards
 * (smartart), a table toolbar + mock table (table), presentation-day choices
 * (delivery), or a grouped fallback card grid for any unknown surface. Every
 * hotspot is a real button labelled from the payload only (`label_th`); the
 * selected option carries `aria-pressed`, a visible mark and a status line.
 * Tapping the selected option again (or the Clear button) clears the pick.
 * Each pick/clear emits canonical `pick=<hotspot>` or '' and announces through
 * a polite live region. No answer keys or hints exist in the payload.
 */
export function HotspotItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const parsedPayload = readHotspotPayload(item.payload)
  const payload = parsedPayload?.payload
  const allHotspotKeys = new Set(
    payload?.groups.flatMap((group) => group.hotspots.map((hotspot) => hotspot.key)) ?? [],
  )
  const [selectedKey, setSelectedKey] = useState<string | null>(() => {
    if (!parsedPayload || !value) return null
    const pick = parseHotspotAnswer(value)
    return pick && allHotspotKeys.has(pick) ? pick : null
  })
  const [announcement, setAnnouncement] = useState('')
  const hotspotSignature = Array.from(allHotspotKeys).join('|')
  const externalSnapshot = JSON.stringify([value ?? null, hotspotSignature])
  const [syncedSnapshot, setSyncedSnapshot] = useState(externalSnapshot)

  // Sync when the parent replaces the answer externally (Arcade Rush timeout
  // / heartbreak placeholders see an unknown pick -> clear selection). Render-
  // time prop adjustment avoids an effect-driven extra render.
  if (parsedPayload && externalSnapshot !== syncedSnapshot) {
    setSyncedSnapshot(externalSnapshot)
    const validKeys = new Set(hotspotSignature ? hotspotSignature.split('|') : [])
    const pick = value ? parseHotspotAnswer(value) : ''
    setSelectedKey(pick && validKeys.has(pick) ? pick : null)
  }

  if (!payload) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="hotspot">
        <p className="ppg-state-line" role="alert">
          {t('itemUnavailable')}
        </p>
      </div>
    )
  }

  const hotspotByKey = new Map(
    payload.groups.flatMap((group) => group.hotspots.map((hotspot) => [hotspot.key, hotspot] as const)),
  )
  const selectedHotspot = selectedKey ? hotspotByKey.get(selectedKey) : undefined
  const surfaceKey = parsedPayload?.surfaceKey ?? 'fallback'
  const surfaceLabel = tRaw(SURFACE_LABEL_KEYS[surfaceKey])
  const rootLabel = tRaw(SURFACE_ROOT_LABEL_KEYS[surfaceKey])
  const hintId = `${idPrefix}-hotspot-hint`

  const emit = (nextKey: string | null) => {
    onChange(nextKey ? formatHotspotAnswer(nextKey) : '')
  }

  const pickHotspot = (hotspot: Hotspot) => {
    if (disabled) return
    if (selectedKey === hotspot.key) {
      setSelectedKey(null)
      emit(null)
      setAnnouncement(t('hotspotCleared'))
      return
    }
    setSelectedKey(hotspot.key)
    emit(hotspot.key)
    setAnnouncement(tRaw('hotspotSelected', { label: hotspot.label_th }))
  }

  const clearSelection = () => {
    if (disabled || !selectedKey) return
    setSelectedKey(null)
    emit(null)
    setAnnouncement(t('hotspotCleared'))
  }

  const hotspotButton = (group: HotspotGroup, hotspot: Hotspot, className: string) => {
    const selected = selectedKey === hotspot.key
    return (
      <button
        key={hotspot.key}
        type="button"
        id={`${idPrefix}-hotspot-${hotspot.key}`}
        className={`ppg-game-hotspot-button ${className}`}
        data-ppg-hotspot={hotspot.key}
        data-ppg-hotspot-group={group.key}
        data-ppg-hotspot-state={selected ? 'selected' : 'idle'}
        data-ppg-hotspot-selected={selected ? 'true' : undefined}
        aria-pressed={selected}
        onClick={() => pickHotspot(hotspot)}
        disabled={disabled}
      >
        <span className="ppg-game-hotspot-glyph-wrap" aria-hidden="true">
          <HotspotGlyph hotspotKey={hotspot.key} />
        </span>
        <span className="ppg-game-hotspot-label">{hotspot.label_th}</span>
        {selected ? (
          <span className="ppg-game-hotspot-mark" aria-hidden="true">
            <Icon name="check" size={14} />
          </span>
        ) : null}
      </button>
    )
  }

  const groupHeadingId = (group: HotspotGroup) => `${idPrefix}-hotspot-group-${group.key}`

  const renderGroupedCards = (variant: 'smartart' | 'delivery' | 'fallback') => (
    <div className={`ppg-game-hotspot-${variant}`} data-ppg-hotspot-groups={variant}>
      {payload.groups.map((group) => (
        <section
          key={group.key}
          className="ppg-game-hotspot-group"
          role="group"
          aria-labelledby={groupHeadingId(group)}
          data-ppg-hotspot-group={group.key}
        >
          <p className="ppg-game-hotspot-group-label" id={groupHeadingId(group)}>
            {group.label_th}
          </p>
          <ul className="ppg-game-hotspot-grid" role="list">
            {group.hotspots.map((hotspot) => (
              <li key={hotspot.key} className="ppg-game-hotspot-grid-item">
                {hotspotButton(
                  group,
                  hotspot,
                  variant === 'smartart'
                    ? 'ppg-game-hotspot-card ppg-game-hotspot-card--smartart'
                    : variant === 'delivery'
                      ? 'ppg-game-hotspot-card ppg-game-hotspot-event-card'
                      : 'ppg-game-hotspot-card',
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )

  const renderRibbon = () => (
    <div className="ppg-game-hotspot-ribbon" data-ppg-hotspot-ribbon="true">
      <div className="ppg-game-hotspot-ribbon-tabs" aria-hidden="true">
        {payload.groups.map((group) => (
          <span key={group.key} className="ppg-game-hotspot-ribbon-tab">
            {group.label_th}
          </span>
        ))}
      </div>
      {payload.groups.map((group) => (
        <section
          key={group.key}
          className="ppg-game-hotspot-ribbon-group"
          role="group"
          aria-labelledby={groupHeadingId(group)}
          data-ppg-hotspot-group={group.key}
        >
          <p className="ppg-game-hotspot-ribbon-group-label" id={groupHeadingId(group)}>
            {group.label_th}
          </p>
          <div className="ppg-game-hotspot-ribbon-commands">
            {group.hotspots.map((hotspot) =>
              hotspotButton(group, hotspot, 'ppg-game-hotspot-command'),
            )}
          </div>
        </section>
      ))}
    </div>
  )

  const renderTable = () => (
    <div className="ppg-game-hotspot-table" data-ppg-hotspot-table="true">
      <div
        className="ppg-game-hotspot-table-toolbar"
        role="group"
        aria-label={t('hotspotTableToolbarLabel')}
        data-ppg-hotspot-table-toolbar="true"
      >
        {payload.groups.map((group) => (
          <section
            key={group.key}
            className="ppg-game-hotspot-table-group"
            role="group"
            aria-labelledby={groupHeadingId(group)}
            data-ppg-hotspot-group={group.key}
          >
            <p className="ppg-game-hotspot-group-label" id={groupHeadingId(group)}>
              {group.label_th}
            </p>
            <div className="ppg-game-hotspot-table-tools">
              {group.hotspots.map((hotspot) =>
                hotspotButton(group, hotspot, 'ppg-game-hotspot-table-tool'),
              )}
            </div>
          </section>
        ))}
      </div>
      <div
        className="ppg-game-hotspot-table-mock"
        aria-hidden="true"
        data-ppg-hotspot-table-mock="true"
      >
        <div className="ppg-game-hotspot-table-row ppg-game-hotspot-table-row--head">
          <span className="ppg-game-hotspot-table-cell" />
          <span className="ppg-game-hotspot-table-cell" />
          <span className="ppg-game-hotspot-table-cell" />
        </div>
        {[0, 1, 2].map((row) => (
          <div key={row} className="ppg-game-hotspot-table-row">
            <span className="ppg-game-hotspot-table-cell" />
            <span className="ppg-game-hotspot-table-cell" />
            <span className="ppg-game-hotspot-table-cell" />
          </div>
        ))}
      </div>
    </div>
  )

  const renderDelivery = () => (
    <div className="ppg-game-hotspot-delivery" data-ppg-hotspot-delivery="true">
      {renderGroupedCards('delivery')}
    </div>
  )

  const renderSmartArt = () => (
    <div className="ppg-game-hotspot-smartart" data-ppg-hotspot-smartart="true">
      {renderGroupedCards('smartart')}
    </div>
  )

  const renderFallback = () => (
    <div className="ppg-game-hotspot-fallback" data-ppg-hotspot-fallback="true">
      {renderGroupedCards('fallback')}
    </div>
  )

  let surfaceBody: ReactNode
  if (surfaceKey === 'ribbon') surfaceBody = renderRibbon()
  else if (surfaceKey === 'smartart') surfaceBody = renderSmartArt()
  else if (surfaceKey === 'table') surfaceBody = renderTable()
  else if (surfaceKey === 'delivery') surfaceBody = renderDelivery()
  else surfaceBody = renderFallback()

  return (
    <div
      className="ppg-game-item"
      data-ppg-game-template="hotspot"
      data-ppg-hotspot-surface={surfaceKey}
    >
      <p className="ppg-game-prompt">{item.prompt_th}</p>
      <div
        className={`ppg-game-hotspot ppg-game-hotspot--${surfaceKey}`}
        role="group"
        aria-label={rootLabel}
        aria-describedby={hintId}
        data-ppg-hotspot-root="true"
        data-ppg-hotspot-surface-root={surfaceKey}
      >
        <div className="ppg-game-hotspot-head">
          <p
            className="ppg-game-hotspot-surface-tag"
            data-ppg-hotspot-surface-tag={surfaceKey}
          >
            {surfaceLabel}
          </p>
          <p className="ppg-game-hotspot-headline" data-ppg-hotspot-headline="true">
            {payload.headline_th}
          </p>
          <div className="ppg-game-hotspot-status-row">
            <p className="ppg-game-hotspot-status" data-ppg-hotspot-status="true">
              {selectedHotspot
                ? tRaw('hotspotSelectedLabel', { label: selectedHotspot.label_th })
                : t('hotspotNoneSelected')}
            </p>
            <button
              type="button"
              className="ppg-game-hotspot-clear"
              data-ppg-hotspot-clear="true"
              aria-label={t('hotspotClearAria')}
              onClick={clearSelection}
              disabled={disabled || !selectedHotspot}
            >
              <span aria-hidden="true">
                <Icon name="refresh" size={14} />
              </span>{' '}
              {t('hotspotClear')}
            </button>
          </div>
          <p id={hintId} className="ppg-game-hint ppg-game-hotspot-hint">
            {t('hotspotHint')}
          </p>
        </div>
        {surfaceBody}
      </div>
      <p className="ppg-game-sr-only" role="status" aria-live="polite" data-ppg-hotspot-live="true">
        {announcement}
      </p>
    </div>
  )
}
