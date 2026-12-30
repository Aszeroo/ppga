'use client'

import { useState } from 'react'

import { useTranslations } from 'next-intl'

import {
  formatChartLabAnswer,
  gameChartLabPayload,
  parseChartLabAnswer,
} from '../../lib/games'
import { Icon } from '../Icon'
import type { GameTemplateItemProps } from './itemTypes'

const VIEW_WIDTH = 420
const VIEW_HEIGHT = 260
const PLOT_LEFT = 76
const PLOT_TOP = 48
const PLOT_WIDTH = 216
const PLOT_HEIGHT = 156
const PLOT_BOTTOM = PLOT_TOP + PLOT_HEIGHT
const PLOT_CENTER_X = PLOT_LEFT + PLOT_WIDTH / 2
const PLOT_CENTER_Y = PLOT_TOP + PLOT_HEIGHT / 2
const LEGEND_X = 304
const LEGEND_ROW = 22

function ChartTypeIcon({ type }: { type: string }) {
  if (type === 'pie') {
    return (
      <svg viewBox="0 0 24 24" className="ppg-game-chart-type-icon" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 4v8h8" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
    )
  }
  if (type === 'column') {
    return (
      <svg viewBox="0 0 24 24" className="ppg-game-chart-type-icon" aria-hidden="true" focusable="false">
        <rect x="4" y="12" width="4" height="8" rx="1" fill="currentColor" />
        <rect x="10" y="6" width="4" height="14" rx="1" fill="currentColor" />
        <rect x="16" y="10" width="4" height="10" rx="1" fill="currentColor" />
      </svg>
    )
  }
  if (type === 'line') {
    return (
      <svg viewBox="0 0 24 24" className="ppg-game-chart-type-icon" aria-hidden="true" focusable="false">
        <path
          d="M3 18l5-6 4 3 4-7 5 4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (type === 'scatter') {
    return (
      <svg viewBox="0 0 24 24" className="ppg-game-chart-type-icon" aria-hidden="true" focusable="false">
        <circle cx="6" cy="16" r="2" fill="currentColor" />
        <circle cx="10" cy="10" r="2" fill="currentColor" />
        <circle cx="15" cy="13" r="2" fill="currentColor" />
        <circle cx="19" cy="6" r="2" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" className="ppg-game-chart-type-icon" aria-hidden="true" focusable="false">
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

function polarPoint(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) }
}

function pieSlicePath(cx: number, cy: number, radius: number, startAngle: number, endAngle: number) {
  const span = Math.min(359.99, Math.max(0.01, endAngle - startAngle))
  const end = startAngle + span
  const startPoint = polarPoint(cx, cy, radius, startAngle)
  const endPoint = polarPoint(cx, cy, radius, end)
  const largeArc = span > 180 ? 1 : 0
  return [
    `M ${cx.toFixed(2)} ${cy.toFixed(2)}`,
    `L ${endPoint.x.toFixed(2)} ${endPoint.y.toFixed(2)}`,
    `A ${radius} ${radius} 0 ${largeArc} 0 ${startPoint.x.toFixed(2)} ${startPoint.y.toFixed(2)}`,
    'Z',
  ].join(' ')
}

function xForIndex(index: number, count: number, spread: boolean): number {
  if (spread) {
    if (count <= 1) return PLOT_CENTER_X
    return PLOT_LEFT + (index / (count - 1)) * PLOT_WIDTH
  }
  return PLOT_LEFT + ((index + 0.5) / Math.max(1, count)) * PLOT_WIDTH
}

/**
 * Chart Lab template (GAME-04 interactive redesign).
 *
 * Shows the data story and a small data table beside a chart-type picker
 * (four SVG icon cards) and element toggle chips. The preview is a live SVG
 * chart that animates for the chosen type (bars grow, line draws, pie slices
 * appear, scatter points pop). Title, legend, data labels and axis titles
 * use the payload's Thai preview labels (`title_th`, `axis_x_th`, `axis_y_th`,
 * `legend_th`) and show or hide as their chips toggle. Pie charts hide the
 * axes and disable the `axis_titles` chip (switching to pie clears it from
 * the answer). Selecting a chart type emits `formatChartLabAnswer(type,
 * elements)`; clicking the selected type toggles it off; toggling an element
 * emits a draft immediately (type may be ''), and the player gates submit on
 * `isGameAnswerComplete`. The preview never evaluates or hints at correctness.
 */
export function ChartLabItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const payload = gameChartLabPayload(item.payload)

  const chartKeys = new Set(payload?.chartOptions.map((option) => option.key) ?? [])
  const elementKeys = new Set(payload?.elementOptions.map((option) => option.key) ?? [])
  const initial = parseChartLabAnswer(value ?? '')
  const initialType = chartKeys.has(initial.type) ? initial.type : ''
  const [selectedType, setSelectedType] = useState<string>(() => initialType)
  const [selectedElements, setSelectedElements] = useState<string[]>(() =>
    initial.elements.filter(
      (key) => elementKeys.has(key) && !(initialType === 'pie' && key === 'axis_titles'),
    ),
  )
  const [announcement, setAnnouncement] = useState('')

  if (!payload) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="chart_lab">
        <p className="ppg-state-line" role="alert">
          {t('itemUnavailable')}
        </p>
      </div>
    )
  }

  const chartByKey = new Map(payload.chartOptions.map((option) => [option.key, option]))
  const elementByKey = new Map(payload.elementOptions.map((option) => [option.key, option]))
  const selectedTypeLabel = selectedType ? chartByKey.get(selectedType)?.label_th ?? '' : ''
  const hasElement = (key: string) => selectedElements.includes(key)
  const { labels, values } = payload.data
  const maxAbs = Math.max(1, ...values.map((entry) => Math.abs(entry)))
  const barOrPointY = (entry: number) => PLOT_BOTTOM - (Math.abs(entry) / maxAbs) * PLOT_HEIGHT

  const handleTypeSelect = (chartKey: string) => {
    if (disabled) return
    const option = chartByKey.get(chartKey)
    if (!option) return
    if (selectedType === chartKey) {
      setSelectedType('')
      onChange(formatChartLabAnswer('', selectedElements))
      setAnnouncement(t('chartTypeCleared'))
      return
    }
    const nextElements =
      chartKey === 'pie'
        ? selectedElements.filter((key) => key !== 'axis_titles')
        : selectedElements
    if (nextElements !== selectedElements) setSelectedElements(nextElements)
    setSelectedType(chartKey)
    onChange(formatChartLabAnswer(chartKey, nextElements))
    setAnnouncement(tRaw('chartTypeSelected', { type: option.label_th }))
  }

  const handleElementToggle = (elementKey: string) => {
    if (disabled) return
    const option = elementByKey.get(elementKey)
    if (!option) return
    if (selectedType === 'pie' && elementKey === 'axis_titles') return
    const wasOn = selectedElements.includes(elementKey)
    const next = wasOn
      ? selectedElements.filter((key) => key !== elementKey)
      : [...selectedElements, elementKey]
    setSelectedElements(next)
    onChange(formatChartLabAnswer(selectedType, next))
    setAnnouncement(
      tRaw(wasOn ? 'chartElementOff' : 'chartElementOn', { element: option.label_th }),
    )
  }

  const pieTotal = values.reduce((sum, entry) => sum + Math.abs(entry), 0)
  const pieSlices = values.map((entry, index) => {
    const shareFor = (value: number) =>
      pieTotal > 0 ? Math.abs(value) / pieTotal : 1 / values.length
    const start = values
      .slice(0, index)
      .reduce((sum, prior) => sum + shareFor(prior) * 360, 0)
    const span = Math.min(359.99, Math.max(0.01, shareFor(entry) * 360))
    const mid = start + span / 2
    const labelPoint = polarPoint(PLOT_CENTER_X, PLOT_CENTER_Y, 48, mid)
    return { index, entry, start, span, labelPoint }
  })

  const renderPreview = () => {
    if (!selectedType) {
      return (
        <svg
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          className="ppg-game-chart-svg"
          role="img"
          aria-label={t('chartPreviewEmpty')}
          data-ppg-chart-preview="true"
          data-ppg-chart-preview-type="none"
        >
          <text x={VIEW_WIDTH / 2} y={VIEW_HEIGHT / 2 + 5} textAnchor="middle" className="ppg-game-chart-placeholder">
            {t('chartPreviewEmpty')}
          </text>
        </svg>
      )
    }

    const showAxes = selectedType !== 'pie'
    const showTitle = hasElement('title')
    const showLegend = hasElement('legend')
    const showDataLabels = hasElement('data_labels')
    const showAxisTitles = hasElement('axis_titles') && showAxes

    const points = values.map((entry, index) => ({
      x: xForIndex(index, values.length, true),
      y: barOrPointY(entry),
      value: entry,
      index,
    }))

    return (
      <svg
        key={selectedType}
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        className="ppg-game-chart-svg"
        role="img"
        aria-label={tRaw('chartPreviewAria', { type: selectedTypeLabel })}
        data-ppg-chart-preview="true"
        data-ppg-chart-preview-type={selectedType}
      >
        {showTitle ? (
          <text
            x={VIEW_WIDTH / 2}
            y={25}
            textAnchor="middle"
            className="ppg-game-chart-title"
            data-ppg-chart-el="title"
          >
            {payload.title_th}
          </text>
        ) : null}

        {showLegend ? (
          <g className="ppg-game-chart-legend" data-ppg-chart-el="legend">
            {selectedType === 'pie' ? (
              <>
                <text
                  x={LEGEND_X}
                  y={PLOT_TOP + 11}
                  className="ppg-game-chart-legend-title"
                  data-ppg-chart-legend-title="true"
                >
                  {payload.legend_th}
                </text>
                {labels.slice(0, 6).map((label, index) => (
                  <g
                    key={`${label}-${index}`}
                    transform={`translate(${LEGEND_X}, ${PLOT_TOP + LEGEND_ROW + index * LEGEND_ROW})`}
                  >
                    <rect
                      width="12"
                      height="12"
                      rx="2"
                      className={`ppg-game-chart-swatch ppg-game-chart-fill-${index % 4}`}
                    />
                    <text x="17" y="11" className="ppg-game-chart-legend-text">
                      {label}
                    </text>
                  </g>
                ))}
              </>
            ) : (
              <g transform={`translate(${LEGEND_X}, ${PLOT_TOP})`}>
                <rect width="12" height="12" rx="2" className="ppg-game-chart-swatch ppg-game-chart-fill-1" />
                <text x="17" y="11" className="ppg-game-chart-legend-text">
                  {payload.legend_th}
                </text>
              </g>
            )}
          </g>
        ) : null}

        {showAxes ? (
          <g className="ppg-game-chart-axes" aria-hidden="true">
            <line x1={PLOT_LEFT} y1={PLOT_BOTTOM} x2={PLOT_LEFT + PLOT_WIDTH} y2={PLOT_BOTTOM} className="ppg-game-chart-axis" />
            <line x1={PLOT_LEFT} y1={PLOT_TOP} x2={PLOT_LEFT} y2={PLOT_BOTTOM} className="ppg-game-chart-axis" />
          </g>
        ) : null}

        {showAxisTitles ? (
          <g className="ppg-game-chart-axis-titles" data-ppg-chart-el="axis_titles">
            <text x={PLOT_CENTER_X} y={VIEW_HEIGHT - 9} textAnchor="middle" className="ppg-game-chart-axis-title">
              {payload.axis_x_th}
            </text>
            <text
              x={20}
              y={PLOT_CENTER_Y}
              textAnchor="middle"
              transform={`rotate(-90 20 ${PLOT_CENTER_Y})`}
              className="ppg-game-chart-axis-title"
            >
              {payload.axis_y_th}
            </text>
          </g>
        ) : null}

        {selectedType === 'column'
          ? values.map((entry, index) => {
              const barWidth = (PLOT_WIDTH / Math.max(1, values.length)) * 0.6
              const x = xForIndex(index, values.length, false) - barWidth / 2
              const y = barOrPointY(entry)
              const height = Math.max(1, PLOT_BOTTOM - y)
              return (
                <g key={`bar-${index}`}>
                  <rect
                    x={x}
                    y={y}
                    width={barWidth}
                    height={height}
                    rx="2"
                    className={`ppg-game-chart-bar ppg-game-chart-fill-${index % 4}`}
                    data-ppg-chart-bar="true"
                    style={{ animationDelay: `${index * 70}ms` }}
                  />
                  {showDataLabels ? (
                    <text
                      x={x + barWidth / 2}
                      y={y - 5}
                      textAnchor="middle"
                      className="ppg-game-chart-datalabel"
                      data-ppg-chart-el="data_labels"
                    >
                      {entry}
                    </text>
                  ) : null}
                </g>
              )
            })
          : null}

        {selectedType === 'line' ? (
          <g>
            <path
              d={points
                .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
                .join(' ')}
              className="ppg-game-chart-line"
              pathLength={1}
              fill="none"
            />
            {points.map((point) => (
              <g key={`line-point-${point.index}`}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="4"
                  className={`ppg-game-chart-point ppg-game-chart-fill-${point.index % 4}`}
                  style={{ animationDelay: `${300 + point.index * 60}ms` }}
                />
                {showDataLabels ? (
                  <text
                    x={point.x}
                    y={point.y - 8}
                    textAnchor="middle"
                    className="ppg-game-chart-datalabel"
                    data-ppg-chart-el="data_labels"
                  >
                    {point.value}
                  </text>
                ) : null}
              </g>
            ))}
          </g>
        ) : null}

        {selectedType === 'scatter'
          ? points.map((point) => (
              <g key={`scatter-point-${point.index}`}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r="5"
                  className={`ppg-game-chart-point ppg-game-chart-fill-${point.index % 4}`}
                  data-ppg-chart-point="true"
                  style={{ animationDelay: `${point.index * 70}ms` }}
                />
                {showDataLabels ? (
                  <text
                    x={point.x}
                    y={point.y - 9}
                    textAnchor="middle"
                    className="ppg-game-chart-datalabel"
                    data-ppg-chart-el="data_labels"
                  >
                    {point.value}
                  </text>
                ) : null}
              </g>
            ))
          : null}

        {selectedType === 'pie'
          ? pieSlices.map((slice) => (
              <g key={`pie-${slice.index}`}>
                <path
                  d={pieSlicePath(
                    PLOT_CENTER_X,
                    PLOT_CENTER_Y,
                    74,
                    slice.start,
                    slice.start + slice.span,
                  )}
                  className={`ppg-game-chart-pie-slice ppg-game-chart-fill-${slice.index % 4}`}
                  data-ppg-chart-pie-slice="true"
                  style={{ animationDelay: `${slice.index * 70}ms` }}
                />
                {showDataLabels ? (
                  <text
                    x={slice.labelPoint.x}
                    y={slice.labelPoint.y}
                    textAnchor="middle"
                    className="ppg-game-chart-datalabel ppg-game-chart-datalabel-pie"
                    data-ppg-chart-el="data_labels"
                  >
                    {slice.entry}
                  </text>
                ) : null}
              </g>
            ))
          : null}
      </svg>
    )
  }

  return (
    <div className="ppg-game-item" data-ppg-game-template="chart_lab">
      <p className="ppg-game-prompt">{item.prompt_th}</p>
      <div className="ppg-game-chart">
        <div className="ppg-game-chart-info">
          <p className="ppg-game-chart-story" data-ppg-chart-story="true">
            {payload.story_th}
          </p>
          <div className="ppg-game-chart-table-wrap">
            <table className="ppg-game-chart-table" data-ppg-chart-table="true">
              <caption className="ppg-game-hint">{t('chartDataLabel')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('chartLabelCol')}</th>
                  <th scope="col">{t('chartValueCol')}</th>
                </tr>
              </thead>
              <tbody>
                {labels.map((label, index) => (
                  <tr key={`${label}-${index}`}>
                    <th scope="row">{label}</th>
                    <td>{values[index]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ppg-game-chart-workspace">
          <div
            className="ppg-game-chart-picker"
            role="group"
            aria-label={t('chartTypeLabel')}
            data-ppg-chart-picker="true"
          >
            <p className="ppg-game-chart-section-label">{t('chartTypeLabel')}</p>
            <div className="ppg-game-chart-types">
              {payload.chartOptions.map((option) => {
                const selected = selectedType === option.key
                return (
                  <button
                    key={option.key}
                    type="button"
                    id={`${idPrefix}-chart-type-${option.key}`}
                    className="ppg-game-chart-type"
                    data-ppg-chart-type={option.key}
                    aria-pressed={selected}
                    aria-label={tRaw('chartTypeAria', { type: option.label_th })}
                    onClick={() => handleTypeSelect(option.key)}
                    disabled={disabled}
                  >
                    <ChartTypeIcon type={option.key} />
                    <span className="ppg-game-chart-type-label">{option.label_th}</span>
                    {selected ? (
                      <span className="ppg-game-chart-type-mark" aria-hidden="true">
                        <Icon name="check" size={14} />
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>

          <div
            className="ppg-game-chart-elements"
            role="group"
            aria-label={t('chartElementsLabel')}
            data-ppg-chart-elements="true"
          >
            <p className="ppg-game-chart-section-label">{t('chartElementsLabel')}</p>
            <div className="ppg-game-chart-el-list">
              {payload.elementOptions.map((option) => {
                const selected = hasElement(option.key)
                const pieAxisDisabled = selectedType === 'pie' && option.key === 'axis_titles'
                return (
                  <button
                    key={option.key}
                    type="button"
                    id={`${idPrefix}-chart-el-${option.key}`}
                    className="ppg-game-chart-el-toggle"
                    data-ppg-chart-element={option.key}
                    data-ppg-chart-element-disabled={pieAxisDisabled ? 'true' : undefined}
                    aria-pressed={selected}
                    onClick={() => handleElementToggle(option.key)}
                    disabled={disabled || pieAxisDisabled}
                  >
                    <span className="ppg-game-chart-el-mark" aria-hidden="true">
                      {selected ? <Icon name="check" size={14} /> : null}
                    </span>
                    <span>{option.label_th}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div
            className="ppg-game-chart-preview"
            data-ppg-chart-preview-wrap="true"
            role="region"
            aria-label={t('chartPreviewRegionLabel')}
            tabIndex={0}
          >
            {renderPreview()}
          </div>
        </div>
      </div>
      <p className="ppg-game-sr-only" role="status" aria-live="polite" data-ppg-chart-live="true">
        {announcement}
      </p>
    </div>
  )
}
