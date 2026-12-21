import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { ppgBody, ppgDisplay } from '../lib/fonts'
import messages from '../messages/th.json'

import './globals.css'
import './styles/components.css'
import './styles/pages.css'
import './styles/arcade-v4.css'
import './styles/quest-console.css'

/** Keep the function next to the Supabase project (ap-southeast-1) where the
 * Vercel plan allows region selection. */
export const preferredRegion = 'sin1'

// ADR-0004 / ticket #50 fonts: the shared next/font pair in `lib/fonts.ts`,
// applied once on the document so both `--font-ppg-*` variables resolve.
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
