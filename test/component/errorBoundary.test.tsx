/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: () => undefined, replace: () => undefined, push: () => undefined }),
  usePathname: () => '/',
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

// next/font/google is a build-time transform; in Vitest it resolves to a
// non-callable stub. Return the two CSS-variable classes the real loaders
// expose so the global-error markup can be asserted.
vi.mock('next/font/google', () => ({
  Press_Start_2P: () => ({ variable: 'font-display-var' }),
  Noto_Sans_Thai: () => ({ variable: 'font-body-var' }),
}))

import { cleanup, fireEvent, render } from '@testing-library/react'
// @ts-expect-error react-dom/server has no bundled types in this repo
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, test, expect } from 'vitest'

import LocaleError from '../../app/[locale]/error'
import GlobalError from '../../app/global-error'
import thMessages from '../../messages/th.json'

afterEach(() => cleanup())

test('locale error boundary announces an alert, retries with retry(), and links home/course', () => {
  const retry = vi.fn()
  const reset = vi.fn()
  const error = Object.assign(new Error('boom'), { digest: 'abc123' })
  const { container, getByRole } = render(<LocaleError error={error} retry={retry} reset={reset} />)

  const alert = getByRole('alert')
  expect(alert.textContent).toContain('abc123')
  expect((alert.textContent ?? '').trim().length).toBeGreaterThan(5)

  const button = getByRole('button')
  expect((button.textContent ?? '').trim().length).toBeGreaterThan(0)
  expect(button.getAttribute('class')).toContain('ppg-cta')
  fireEvent.click(button)
  expect(retry).toHaveBeenCalledTimes(1)
  expect(reset).not.toHaveBeenCalled()

  const links = [...container.querySelectorAll('a')].map((link) => link.getAttribute('href'))
  expect(links).toContain('/')
  expect(links).toContain('/course')
})

test('locale error boundary falls back to reset() when retry is absent', () => {
  const reset = vi.fn()
  const { getByRole } = render(<LocaleError error={new Error('boom')} reset={reset} />)
  fireEvent.click(getByRole('button'))
  expect(reset).toHaveBeenCalledTimes(1)
  expect(getByRole('alert').textContent).not.toContain('undefined')
})

test('global error boundary ships its own html/body document with alert and retry', () => {
  const error = Object.assign(new Error('boom'), { digest: 'g1' })
  const markup = renderToStaticMarkup(
    <GlobalError error={error} retry={() => undefined} reset={() => undefined} />,
  )
  expect(markup).toContain('<html lang="th"')
  expect(markup).toContain('font-display-var')
  expect(markup).toMatch(/<body[^>]*class="font-body-var"/)
  expect(markup).toContain(`<title>${thMessages.metadata.errorTitle}</title>`)
  expect(markup).toContain('role="alert"')
  expect(markup).toContain('g1')
  expect(markup).toMatch(/<button[^>]*type="button"/)
  expect(markup).toContain('href="/"')
  expect(markup).toContain('href="/course"')
})
