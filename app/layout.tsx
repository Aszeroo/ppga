import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { Noto_Sans_Thai, Press_Start_2P } from 'next/font/google'

import messages from '../messages/th.json'

import './globals.css'
import './styles/components.css'
import './styles/pages.css'
import './styles/arcade-v4.css'
import './styles/quest-console.css'

/** Keep the function next to the Supabase project (ap-southeast-1) where the
 * Vercel plan allows region selection. */
export const preferredRegion = 'sin1'

/**
 * ADR-0004 / ticket #50 fonts: the V3 design system's type pair, loaded via
 * `next/font/google`.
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
const ppgDisplay = Press_Start_2P({
  weight: '400',
  style: 'normal',
  display: 'swap',
  preload: true,
  subsets: ['latin'],
  variable: '--font-ppg-display',
})

const ppgBody = Noto_Sans_Thai({
  weight: ['400', '600', '700', '800'],
  style: 'normal',
  display: 'swap',
  preload: true,
  subsets: ['thai', 'latin'],
  variable: '--font-ppg-body',
})


export const metadata: Metadata = {
  title: {
    default: messages.metadata.rootTitle,
    template: messages.metadata.titleTemplate,
  },
  description: messages.metadata.rootDescription,
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="th" className={ppgDisplay.variable}>
      <body className={ppgBody.variable}>
        <noscript>
          <p
            style={{
              margin: 0,
              padding: 'var(--ppg-space-3)',
              backgroundColor: 'var(--ppg-yellow-tint)',
              color: 'var(--ppg-ink)',
              textAlign: 'center',
              borderBottom: 'var(--ppg-border-2) solid var(--ppg-ink)',
            }}
          >
            {messages.metadata.noscript}
          </p>
        </noscript>
        {children}
      </body>
    </html>
  )
}
