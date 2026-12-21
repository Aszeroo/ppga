/**
 * @vit-environment jsdom
 */
import { vi } from 'vitest'

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock, replace: () => undefined, push: () => undefined }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import thMessages from '../../messages/th.json'
import { PublicationConsole } from '../../app/[locale]/admin/publication/PublicationConsole'
import type { PublicationModuleRow } from '../../lib/admin/publication'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const modules: PublicationModuleRow[] = [
  {
    module_key: 'chapter-01',
    order_index: 1,
    title_th: 'Chapter One TH',
    title_en: 'Chapter One',
    publication_state: 'published',
    lock_state: 'open',
    lessons: [
      {
        lesson_key: 'chapter-01-lesson-01',
        module_key: 'chapter-01',
        order_index: 1,
        title_th: 'Lesson One TH',
        title_en: 'Lesson One',
        publication_state: 'published',
      },
      {
        lesson_key: 'chapter-01-lesson-02',
        module_key: 'chapter-01',
        order_index: 2,
        title_th: 'Lesson Two TH',
        title_en: 'Lesson Two',
        publication_state: 'draft',
      },
    ],
  },
  {
    module_key: 'module-01',
    order_index: 1,
    title_th: 'Legacy One TH',
    title_en: 'Legacy One',
    publication_state: 'archived',
    lock_state: 'locked',
    lessons: [
      {
        lesson_key: 'module-01-lesson-01',
        module_key: 'module-01',
        order_index: 1,
        title_th: 'Legacy Lesson TH',
        title_en: 'Legacy Lesson',
        publication_state: 'archived',
      },
    ],
  },
]

function renderConsole(rows: PublicationModuleRow[] = modules) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <PublicationConsole modules={rows} action="/api/curriculum/publication" />
    </NextIntlClientProvider>,
  )
}

test('rows are grouped by course scope, with exact keys and Thai state/lock labels', () => {
  const { container } = renderConsole()
  const chapterGroup = container.querySelector('[data-ppg-publication-group="chapter"]') as HTMLElement
  const legacyGroup = container.querySelector('[data-ppg-publication-group="legacy"]') as HTMLElement
  expect(chapterGroup).toBeTruthy()
  expect(legacyGroup).toBeTruthy()
  expect(chapterGroup.textContent).toContain(thMessages.admin.publication.groupActive)
  expect(legacyGroup.textContent).toContain(thMessages.admin.publication.groupLegacy)

  const keys = Array.from(container.querySelectorAll('[data-ppg-publication-row]')).map((row) =>
    row.getAttribute('data-ppg-publication-row'),
  )
  expect(keys).toEqual([
    'chapter-01',
    'chapter-01-lesson-01',
    'chapter-01-lesson-02',
    'module-01',
    'module-01-lesson-01',
  ])
  const text = container.textContent ?? ''
  for (const key of keys) expect(text).toContain(key)
  expect(text).toContain(thMessages.admin.publication.published)
  expect(text).toContain(thMessages.admin.publication.draft)
  expect(text).toContain(thMessages.admin.publication.archived)
  expect(text).toContain(
    thMessages.admin.publication.lockLabel.replace('{lock}', thMessages.admin.publication.lockOpen),
  )
  expect(text).toContain(
    thMessages.admin.publication.lockLabel.replace('{lock}', thMessages.admin.publication.lockLocked),
  )
  expect(text).not.toMatch(/lock_state|publication_state|\bopen\b|\blocked\b/)
  expect(text).toContain(thMessages.admin.publication.scopeChapter)
  expect(text).toContain(thMessages.admin.publication.scopeLegacy)
  expect(text).toContain(thMessages.admin.publication.scopeLesson)
})

test('choosing a lesson row fills the toggle form with the exact lesson key and its current state', () => {
  const { container } = renderConsole()
  const lessonRow = container.querySelector(
    '[data-ppg-publication-row="chapter-01-lesson-02"]',
  ) as HTMLElement
  const choose = within(lessonRow).getByRole('button', {
    name: `${thMessages.admin.publication.choose} chapter-01-lesson-02`,
  })
  fireEvent.click(choose)

  const keyInput = container.querySelector('#admin_publication_key') as HTMLInputElement
  const stateSelect = container.querySelector('#admin_publication_state') as HTMLSelectElement
  expect(keyInput.value).toBe('chapter-01-lesson-02')
  expect(stateSelect.value).toBe('draft')
  expect(document.activeElement).toBe(keyInput)
})

test('toggling a chapter lesson posts JSON after inline confirmation, announces success and refreshes', async () => {
  let resolveFetch: (value: { status: number; json: () => Promise<unknown> }) => void = () => undefined
  const fetchMock = vi.fn(
    () =>
      new Promise<{ status: number; json: () => Promise<unknown> }>((resolve) => {
        resolveFetch = resolve
      }),
  )
  vi.stubGlobal('fetch', fetchMock)

  const { container } = renderConsole()
  const lessonRow = container.querySelector(
    '[data-ppg-publication-row="chapter-01-lesson-02"]',
  ) as HTMLElement
  fireEvent.click(
    within(lessonRow).getByRole('button', {
      name: `${thMessages.admin.publication.choose} chapter-01-lesson-02`,
    }),
  )
  fireEvent.change(container.querySelector('#admin_publication_state') as HTMLSelectElement, {
    target: { value: 'published' },
  })

  const form = container.querySelector('[data-ppg-admin-form="publication"]') as HTMLFormElement
  const submit = form.querySelector('button[type=submit]') as HTMLButtonElement
  fireEvent.click(submit)
  const confirmPanel = form.querySelector('[data-ppg-admin-confirm]') as HTMLElement
  expect(confirmPanel).toBeTruthy()
  expect(confirmPanel.textContent).toContain('chapter-01-lesson-02')
  expect(confirmPanel.textContent).toContain(thMessages.admin.publication.published)
  expect(fetchMock).not.toHaveBeenCalled()

  fireEvent.click(form.querySelector('[data-ppg-confirm-submit]') as HTMLButtonElement)
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/api/curriculum/publication')
  expect(init.method).toBe('POST')
  expect(JSON.parse(String(init.body))).toEqual({
    target_key: 'chapter-01-lesson-02',
    new_state: 'published',
  })
  expect(within(form).getByText(thMessages.admin.states.busy)).toBeTruthy()

  resolveFetch({ status: 200, json: async () => ({ ok: true, detail: 'ok' }) })
  await waitFor(() => {
    expect(within(form).getByText(thMessages.admin.publication.success)).toBeTruthy()
  })
  expect(refreshMock).toHaveBeenCalled()
})

test('a chapter toggle and a legacy lesson toggle both reach the route with the exact keys', async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    status: 200,
    json: async () => ({ ok: true, detail: 'ok' }),
  })
  vi.stubGlobal('fetch', fetchMock)

  const { container } = renderConsole()
  const form = container.querySelector('[data-ppg-admin-form="publication"]') as HTMLFormElement

  const chapterRow = container.querySelector('[data-ppg-publication-row="chapter-01"]') as HTMLElement
  fireEvent.click(
    within(chapterRow).getByRole('button', {
      name: `${thMessages.admin.publication.choose} chapter-01`,
    }),
  )
  fireEvent.change(container.querySelector('#admin_publication_state') as HTMLSelectElement, {
    target: { value: 'archived' },
  })
  fireEvent.click(form.querySelector('button[type=submit]') as HTMLButtonElement)
  fireEvent.click(form.querySelector('[data-ppg-confirm-submit]') as HTMLButtonElement)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  const [, init0] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(JSON.parse(String(init0.body))).toEqual({
    target_key: 'chapter-01',
    new_state: 'archived',
  })

  await waitFor(() => expect(form.querySelector('[data-ppg-confirm-submit]')).toBeNull())
  fireEvent.change(container.querySelector('#admin_publication_key') as HTMLInputElement, {
    target: { value: 'module-01-lesson-01' },
  })
  fireEvent.change(container.querySelector('#admin_publication_state') as HTMLSelectElement, {
    target: { value: 'published' },
  })
  fireEvent.click(form.querySelector('button[type=submit]') as HTMLButtonElement)
  fireEvent.click(form.querySelector('[data-ppg-confirm-submit]') as HTMLButtonElement)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  const [, init1] = fetchMock.mock.calls[1] as unknown as [string, RequestInit]
  expect(JSON.parse(String(init1.body))).toEqual({
    target_key: 'module-01-lesson-01',
    new_state: 'published',
  })
})

test('inline Thai validation rejects empty and malformed keys before fetch; server errors stay inline', async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    status: 404,
    json: async () => ({ ok: false, detail: 'not_found' }),
  })
  vi.stubGlobal('fetch', fetchMock)

  const { container } = renderConsole()
  const form = container.querySelector('[data-ppg-admin-form="publication"]') as HTMLFormElement
  const submit = form.querySelector('button[type=submit]') as HTMLButtonElement
  const keyInput = container.querySelector('#admin_publication_key') as HTMLInputElement

  fireEvent.click(submit)
  expect(within(form).getByRole('alert').textContent).toBe(
    thMessages.admin.publication.keyRequired,
  )
  expect(fetchMock).not.toHaveBeenCalled()

  fireEvent.change(keyInput, { target: { value: 'draft-01' } })
  fireEvent.click(submit)
  expect(within(form).getByRole('alert').textContent).toBe(
    thMessages.admin.publication.invalidKey,
  )
  expect(fetchMock).not.toHaveBeenCalled()

  fireEvent.change(keyInput, { target: { value: 'chapter-99' } })
  fireEvent.click(submit)
  fireEvent.click(form.querySelector('[data-ppg-confirm-submit]') as HTMLButtonElement)
  await waitFor(() => {
    expect(within(form).getByRole('alert').textContent).toBe(
      thMessages.admin.errors.notFound,
    )
  })
  expect(refreshMock).not.toHaveBeenCalled()
  const [, init0] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(JSON.parse(String(init0.body))).toEqual({
    target_key: 'chapter-99',
    new_state: 'draft',
  })
})
