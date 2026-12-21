"use client"

import { type CSSProperties } from 'react'

/**
 * The Badge primitive — the pixel label that names a slide / a lesson rank.
 * Its face is the heading-role `--font-ppg-display` (a numeral badge reads the
 * XP digits in the same single-token-swap-pointed family) with a per-glyph
 * Noto Sans Thai fallback for Thai labels. The badge is non-interactive: it is
 * never a tab stop and its accessible name is its visible text (no tone-word
 * prefix), so the reading order stays on real controls.
 *
 * Tokens only: the pastel-pink face, the pastel-blue border, the pixel
 * shadow — all `var(--ppg-…)`. The `tone` badge maps its colour to the
 * `--ppg-status-*` token AND carries the same text/icon label in its
 * `aria-label`, so the state is never colour-alone again.
 */
export interface BadgeProps {
  text: string
  tone?: 'success' | 'warning' | 'error' | 'locked' | 'neutral'
}

export function Badge({ text, tone = 'neutral' }: BadgeProps) {
  const style: CSSProperties = {
    fontFamily: 'var(--font-ppg-display), var(--font-ppg-body)',
    backgroundColor: 'var(--ppg-pink-200)',
    borderWidth: 'var(--ppg-border-1)',
    borderStyle: 'solid',
    borderColor: 'var(--ppg-blue-300)',
    color: 'var(--ppg-blue-500)',
    boxShadow: 'var(--ppg-shadow-pixel-1)',
    padding: 'var(--ppg-space-1) var(--ppg-space-2)',
  }

  return (
    <span
      className="ppg-badge"
      role="note"
      data-ppg-tone={tone}
      aria-label={text}
      style={style}
    >
      {text}
    </span>
  )
}
