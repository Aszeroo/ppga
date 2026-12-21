"use client"

import { type CSSProperties } from 'react'

import { useTranslations } from 'next-intl'

/**
 * The Card primitive — the pastel-blue 8-bit surface a slide / a lesson
 * lives on. A labelled `section` (`region`) names its state and heading; it is
 * not a tab stop (A11Y-02: only real controls take keyboard focus), the pixel
 * shadow (`--ppg-shadow-pixel-*`) steps
 * the 8-bit depth, and the border is a pixel (`--ppg-border-1`) not a
 * smoothing curve.
 *
 * Tokens only. The heading role inside the card resolves the single-token
 * swap point `--font-ppg-display` with a Noto Sans Thai fallback per glyph; the body text
 * inside rides Noto Sans Thai (`--font-ppg-body`) for the long-form Thai readability. No
 * ad-hoc colour is here: the accent border is the `--ppg-blue-300` token.
 */
export interface CardProps {
  heading: string
  body: string
  status?: 'available' | 'locked' | 'warning' | 'error'
  /** Heading element level (default h1 keeps existing consumers unchanged;
   * pages with their own h1 pass h2). */
  headingLevel?: 'h1' | 'h2' | 'h3'
}

export function Card({ heading, body, status = 'available', headingLevel = 'h1' }: CardProps) {
  const Heading = headingLevel
  const t = useTranslations('gallery')

  const locked = status === 'locked'

  const style: CSSProperties = {
    backgroundColor: locked ? 'var(--ppg-state-locked-bg)' : 'var(--ppg-bg-surface)',
    color: locked ? 'var(--ppg-state-locked-fg)' : 'var(--ppg-fg-heading)',
    borderWidth: 'var(--ppg-border-1)',
    borderColor: locked ? 'var(--ppg-status-locked)' : 'var(--ppg-blue-300)',
    borderStyle: 'solid',
    boxShadow: 'var(--ppg-shadow-pixel-2)',
    padding: 'var(--ppg-space-3)',
    fontFamily: 'var(--font-ppg-body)',
  }

  return (
    <section
      // the `.ppg-card` class is the `:focus-visible` ring target in globals.css
      className="ppg-card"
      data-ppg-state={status}
      aria-label={`${t(`states.${status}`)} — ${heading}`}
      style={style}
    >
      <Heading
        className="ppg-heading ppg-heading-text"
      >
        {heading}
      </Heading>
      <p className="ppg-card-text">{body}</p>
    </section>
  )
}
