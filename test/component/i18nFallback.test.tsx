/**
 * @vit-environment jsdom
 */
import { render, cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())
import { NextIntlClientProvider } from 'next-intl'
import { useTranslations } from 'next-intl'

import { test, expect } from 'vitest'
import { humanReadableFallback } from '../../lib/i18n/fallbackText'

import thMessages from '../../messages/th.json'

/**
 * Missing-key fallback, component test (CI runs it in jsdom): a missing key
 * must never land as the raw key path or `undefined` on the page. These
 * assertions read the rendered text — observable behaviour only.
 */
function Copy({ namespace }: { namespace: string }) {
  const t = useTranslations(namespace)
  return <p data-testid="copy">{t('missingKey')}</p>
}

function renderedText(namespace: string, fallbackOn: boolean): string {
  const container = document.createElement('document')
  const { getByTestId } = render(
    <NextIntlClientProvider
      locale="th"
      messages={thMessages}
      getMessageFallback={
        fallbackOn ? ({ key, namespace }: { key: string; namespace?: string }) => humanReadableFallback(key, namespace) : undefined
      }
    >
      <Copy namespace={namespace} />
    </NextIntlClientProvider>,
    { container },
  )
  return getByTestId('copy').textContent ?? 'undefined'
}

test('missing key falls to human-readable text, never a raw key or undefined', () => {
  const th = renderedText('profile', true)
  expect(th).toContain('(text unavailable)')
  expect(th).not.toContain('profile.notAKey')
  expect(th).not.toContain('undefined')
})
