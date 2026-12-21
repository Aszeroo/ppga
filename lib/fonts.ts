import { Noto_Sans_Thai, Press_Start_2P } from 'next/font/google'

/**
 * ADR-0004 / ticket #50 fonts: the V3 design system's type pair, loaded via
 * `next/font/google`. Shared by `app/layout.tsx` and `app/global-error.tsx`
 * so the root error document (which replaces the root layout) still defines
 * `--font-ppg-display` / `--font-ppg-body` for Thai text.
 *
 * `Press_Start_2P` is the **display** role (logo, headings, labels, numerals)
 * and is ASCII-only by design — a Thai display string falls through to the
 * body family per glyph in the stack (`--font-ppg-display, --font-ppg-body`,
 * `app/globals.css`), which is native browser behaviour, not a hand-written
 * `unicode-range` clone. `Noto_Sans_Thai` is the **body** role (the `thai`
 * subset carries every Thai glyph; `latin` covers ASCII body copy and the
 * display fallback). Body copy never uses the display font (brief §8).
 *
 * The classes ride `<html>` + `<body>` so both variables are inline-set once
 * on the document; every token a component consumes comes from
 * `app/globals.css` (`--ppg-*`), never an ad-hoc colour.
 */
export const ppgDisplay = Press_Start_2P({
  weight: '400',
  style: 'normal',
  display: 'swap',
  preload: true,
  subsets: ['latin'],
  variable: '--font-ppg-display',
})

export const ppgBody = Noto_Sans_Thai({
  weight: ['400', '600', '700', '800'],
  style: 'normal',
  display: 'swap',
  preload: true,
  subsets: ['thai', 'latin'],
  variable: '--font-ppg-body',
})
