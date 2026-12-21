"use client"

import { type CSSProperties } from 'react'

import { useTranslations } from 'next-intl'

/**
 * The StatusPill primitive — the small pixel capsule that reports a lesson
 * status. The 4 tokens map colour; the pill is always the pill's *own*
 * `aria-label` text + the `role="status"` so the alert is announced too —
 * state never rides the hue alone (`app/globals.css`'s `.ppg-state-locked`
 * stripe + the `“Locked”` prefix). It is a non-interactive status label, so
 * it carries NO `tabIndex`: a dialog with nine pills must not add nine stops
 * to the keyboard walk.
 *
 * Tokens only: the `--ppg-status-{success|warning|error|locked}` colour,
 * the pastel-blue face, the pixel border. The heading-role family
 * (`--font-ppg-display`) reads the numeral badge inside the pill with the same
 * per-glyph Noto Sans Thai fallback — a Thai status label falls to Noto Sans Thai.
 */
export interface StatusPillProps {
  label: string
  tone: 'success' | 'warning' | 'error' | 'locked'
}

export function StatusPill({ label, tone }: StatusPillProps) {
  const t = useTranslations('gallery')

  const style: CSSProperties = {
    fontFamily: 'var(--font-ppg-display), var(--font-ppg-body)',
    backgroundColor: 'var(--ppg-blue-100)',
    borderWidth: 'var(--ppg-border-2)',
    borderStyle: 'solid',
    borderColor:
      tone === 'success'
        ? 'var(--ppg-status-success)'
        : tone === 'warning'
          ? 'var(--ppg-status-warning)'
          : tone === 'error'
            ? 'var(--ppg-status-error)'
            : 'var(--ppg-status-locked)',
    color: 'var(--ppg-blue-500)',
    boxShadow: 'var(--ppg-shadow-pixel-1)',
    padding: 'var(--ppg-space-1) var(--ppg-space-3)',
  }

  return (
    <span
      className="ppg-status-pill"
      data-ppg-tone={tone}
      role="status"
      aria-label={`${t(`tones.${tone}`)} — ${label}`}
      style={style}
    >
      {label}
    </span>
  )
}
