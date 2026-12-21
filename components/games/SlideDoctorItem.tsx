'use client'

import { useTranslations } from 'next-intl'

import { gameChoiceOptions } from '../../lib/games'
import type { GameTemplateItemProps } from './itemTypes'

/**
 * Slide Doctor template (GAME-03): a read-only mock slide frame plus an
 * accessible radio group of fix options. The payload is validated through
 * `gameChoiceOptions`; a malformed payload renders a Thai unavailable line
 * instead of crashing. Every option row is at least 44px tall (CSS) and the
 * radio group is named by its prompt through `aria-labelledby`.
 */
interface SlideShape {
  title: string
  lines: string[]
}

function readSlide(payload: unknown): SlideShape | null {
  if (!payload || typeof payload !== 'object') return null
  const raw = (payload as { slide?: unknown }).slide
  if (!raw || typeof raw !== 'object') return null
  const title = (raw as { title_th?: unknown }).title_th
  const rawLines = (raw as { lines?: unknown }).lines
  if (typeof title !== 'string' || title.trim().length === 0) return null
  if (!Array.isArray(rawLines)) return null
  const lines = rawLines.filter((line): line is string => typeof line === 'string')
  if (lines.length === 0) return null
  return { title, lines }
}

export function SlideDoctorItem({ item, value, onChange, disabled, idPrefix }: GameTemplateItemProps) {
  const t = useTranslations('games')
  const slide = readSlide(item.payload)
  const options = gameChoiceOptions(item.payload)

  if (!slide || options.length === 0) {
    return (
      <div className="ppg-game-item" data-ppg-game-template="slide_doctor">
        <p className="ppg-state-line" role="alert">{t('itemUnavailable')}</p>
      </div>
    )
  }

  const promptId = `${idPrefix}-prompt`
  const groupName = `${idPrefix}-choice`

  return (
    <div className="ppg-game-item" data-ppg-game-template="slide_doctor">
      <div
        className="ppg-game-slide"
        role="group"
        aria-label={t('mockSlideLabel')}
        data-ppg-game-slide="true"
      >
        <p className="ppg-game-slide-kicker">{t('mockSlideLabel')}</p>
        <p className="ppg-game-slide-title">{slide.title}</p>
        <ul className="ppg-game-slide-lines">
          {slide.lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      </div>
      <p id={promptId} className="ppg-game-prompt">{item.prompt_th}</p>
      <fieldset className="ppg-game-fieldset" aria-labelledby={promptId}>
        <legend className="ppg-game-legend">{t('chooseOne')}</legend>
        <div className="ppg-game-options">
          {options.map((option) => {
            const optionId = `${idPrefix}-opt-${option.key}`
            return (
              <label
                key={option.key}
                htmlFor={optionId}
                className="ppg-game-option"
                data-ppg-game-option={option.key}
              >
                <input
                  type="radio"
                  id={optionId}
                  name={groupName}
                  value={option.key}
                  checked={value === option.key}
                  onChange={() => onChange(option.key)}
                  disabled={disabled}
                  className="ppg-game-radio"
                />
                <span className="ppg-game-option-text">{option.text_th}</span>
              </label>
            )
          })}
        </div>
      </fieldset>
    </div>
  )
}
