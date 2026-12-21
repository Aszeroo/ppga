'use client'

import { NextIntlClientProvider } from 'next-intl'
import { type ComponentProps, type ReactNode } from 'react'

import { humanReadableFallback } from '../lib/i18n/fallbackText'

type ProviderMessages = ComponentProps<typeof NextIntlClientProvider>['messages']

/**
 * PERF-01: the server layout cannot pass the `getMessageFallback` function
 * directly through the RSC boundary (Next rejects function props from Server
 * Components). This tiny Client Component owns the provider so the pure
 * fallback stays wired on the client and a missing Thai message renders
 * human-readable text instead of a raw key path.
 */
export function ClientIntlProvider({
  locale,
  messages,
  children,
}: {
  locale: string
  messages: ProviderMessages
  children: ReactNode
}) {
  return (
    <NextIntlClientProvider
      locale={locale}
      timeZone="Asia/Bangkok"
      messages={messages}
      getMessageFallback={({ key, namespace }) => humanReadableFallback(key, namespace)}
    >
      {children}
    </NextIntlClientProvider>
  )
}
