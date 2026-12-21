// fallow-ignore-file unused-file // next.config's createNextIntlPlugin reads this by path, not import.
import 'server-only'

import { getRequestConfig } from 'next-intl/server'
import { type IntlError } from 'use-intl/core'

import { humanReadableFallback } from './fallbackText'

/** Thai-only request config: every request renders the Thai message bundle. */
export default getRequestConfig(async () => {
  const messages = (await import('../../messages/th.json')).default

  return {
    locale: 'th',
    timeZone: 'Asia/Bangkok',
    messages,
    getMessageFallback: ({ key, namespace }: { key: string; namespace?: string }) =>
      humanReadableFallback(key, namespace),
    onError: (error: IntlError) => {
      if (error.code === 'MISSING_MESSAGE') {
        console.warn(`[ppga i18n] missing message: ${error.originalMessage}`)
      }
    },
  }
})
