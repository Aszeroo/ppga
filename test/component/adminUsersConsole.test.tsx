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

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, test, expect } from 'vitest'

import thMessages from '../../messages/th.json'
import { UsersConsole } from '../../app/[locale]/admin/users/UsersConsole'
import type { AdminUserRow } from '../../lib/admin/users'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function makeRoster(): AdminUserRow[] {
  const rows: AdminUserRow[] = []
  for (let i = 1; i <= 29; i += 1) {
    const studentId = String(64110000 + i)
    rows.push({
      id: `${studentId}-0000-4000-8000-${String(i).padStart(12, '0')}`,
      student_id: studentId,
      full_name: `Learner ${i}`,
      role: 'learner',
      created_at: '2026-11-18T00:00:00Z',
    })
  }
  rows.push({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    student_id: 'teacher01',
    full_name: 'Teacher One',
    role: 'teacher',
    created_at: '2026-11-18T00:00:00Z',
  })
  rows.push({
    id: 'bbbbbbbb-0000-4000-8000-000000000002',
    student_id: 'admin01',
    full_name: 'Admin One',
    role: 'admin',
    created_at: '2026-11-18T00:00:00Z',
  })
  return rows
}

function renderConsole(users = makeRoster()) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <UsersConsole
        users={users}
        roleAction="/api/admin/role"
        consentAction="/api/admin/consent"
        overrideAction="/api/admin/override"
      />
    </NextIntlClientProvider>,
  )
}

const rowTexts = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('tr[data-ppg-user-row]')).map(
    (row) => row.textContent ?? '',
  )

test('roster shows all 29 profiles across real pages: page 2 reaches the row hidden past 20', () => {
  const { container } = renderConsole()
  const rows = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(rows).toHaveLength(20)
  expect(rows.some((row) => row.getAttribute('data-ppg-user-row') === '64110001')).toBe(true)
  expect(rows.some((row) => row.getAttribute('data-ppg-user-row') === '64110029')).toBe(false)

  const count = container.querySelector('[data-ppg-admin-users-count]')
  expect(count?.textContent).toBe(
    thMessages.admin.users.showing.replace('{shown}', '31').replace('{total}', '31'),
  )

  fireEvent.click(screen.getByRole('button', { name: thMessages.admin.users.nextPage }))
  const pageTwo = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(pageTwo).toHaveLength(11)
  expect(pageTwo.some((row) => row.getAttribute('data-ppg-user-row') === '64110029')).toBe(true)
  expect(screen.getByText(thMessages.admin.users.pageInfo.replace('{page}', '2').replace('{pages}', '2'))).toBeTruthy()
})

test('search finds hidden users by id/name/UUID and the role filter narrows staff roles', () => {
  const { container } = renderConsole()
  const search = container.querySelector('#admin_users_search') as HTMLInputElement

  fireEvent.change(search, { target: { value: '64110029' } })
  let rows = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(rows).toHaveLength(1)
  expect(rows[0].getAttribute('data-ppg-user-row')).toBe('64110029')
  expect(container.querySelector('[data-ppg-admin-users-count]')?.textContent).toBe(
    thMessages.admin.users.showing.replace('{shown}', '1').replace('{total}', '31'),
  )

  fireEvent.change(search, { target: { value: 'learner 12' } })
  rows = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(rows).toHaveLength(1)
  expect(rows[0].getAttribute('data-ppg-user-row')).toBe('64110012')

  fireEvent.change(search, { target: { value: 'BBBBBBBB-0000' } })
  rows = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(rows).toHaveLength(1)
  expect(rows[0].getAttribute('data-ppg-user-row')).toBe('admin01')

  fireEvent.change(search, { target: { value: '' } })
  const roleFilter = container.querySelector('#admin_users_role_filter') as HTMLSelectElement
  fireEvent.change(roleFilter, { target: { value: 'teacher' } })
  rows = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(rows).toHaveLength(1)
  expect(rows[0].getAttribute('data-ppg-user-row')).toBe('teacher01')

  fireEvent.change(roleFilter, { target: { value: 'admin' } })
  rows = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(rows).toHaveLength(1)
  expect(rows[0].getAttribute('data-ppg-user-row')).toBe('admin01')

  fireEvent.change(search, { target: { value: 'no-such-person' } })
  rows = Array.from(container.querySelectorAll('tr[data-ppg-user-row]'))
  expect(rows).toHaveLength(0)
  expect(screen.getByText(thMessages.admin.users.noResults)).toBeTruthy()
})

test('profile UUID is secondary copyable data and the picker selects hidden users without a UUID', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })

  const roster = makeRoster()
  const { container } = renderConsole(roster)

  // UUID visible on the row.
  expect(rowTexts(container)[0]).toContain(roster[0].id)

  const copyButton = screen.getByRole('button', {
    name: `${thMessages.admin.users.copyId} ${roster[0].student_id}`,
  })
  fireEvent.click(copyButton)
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(roster[0].id)
  })
  expect(
    await screen.findByText(
      thMessages.admin.users.copied.replace('{studentId}', roster[0].student_id),
    ),
  ).toBeTruthy()

  // The consent picker lists all 29 users (including the page-2 learner).
  const picker = container.querySelector('#admin_consent_target_picker') as HTMLSelectElement
  expect(picker.options).toHaveLength(32)
  const hidden = roster[28]
  fireEvent.change(picker, { target: { value: hidden.id } })
  expect((container.querySelector('#admin_consent_target_id') as HTMLInputElement).value).toBe(hidden.id)
  const hint = container.querySelector('#admin_consent_target_id_hint')
  expect(hint?.textContent).toContain(hidden.student_id)
  expect(hint?.textContent).toContain(hidden.full_name)
})

test('inline Thai validation rejects empty/invalid target UUIDs before any fetch', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderConsole()
  const form = container.querySelector('[data-ppg-admin-form="consent"]') as HTMLFormElement
  const submit = form.querySelector('button[type=submit]') as HTMLButtonElement

  fireEvent.click(submit)
  expect(within(form).getByRole('alert').textContent).toBe(thMessages.admin.users.targetRequired)
  expect(fetchMock).not.toHaveBeenCalled()

  fireEvent.change(container.querySelector('#admin_consent_target_id') as HTMLInputElement, {
    target: { value: 'not-a-uuid' },
  })
  fireEvent.click(submit)
  expect(within(form).getByRole('alert').textContent).toBe(thMessages.admin.users.targetInvalid)
  expect(fetchMock).not.toHaveBeenCalled()
  expect(form.querySelector('[data-ppg-admin-confirm]')).toBeNull()
})

test('consent form confirms inline, disables while busy, posts JSON, announces success and refreshes', async () => {
  let resolveFetch: (value: { status: number; json: () => Promise<unknown> }) => void = () => undefined
  const fetchMock = vi.fn(
    () =>
      new Promise<{ status: number; json: () => Promise<unknown> }>((resolve) => {
        resolveFetch = resolve
      }),
  )
  vi.stubGlobal('fetch', fetchMock)

  const roster = makeRoster()
  const { container } = renderConsole(roster)
  const form = container.querySelector('[data-ppg-admin-form="consent"]') as HTMLFormElement
  const submit = form.querySelector('button[type=submit]') as HTMLButtonElement
  const target = roster[28]

  fireEvent.change(container.querySelector('#admin_consent_target_id') as HTMLInputElement, {
    target: { value: target.id },
  })
  fireEvent.change(container.querySelector('#admin_consent_flag') as HTMLSelectElement, {
    target: { value: 'false' },
  })
  fireEvent.click(submit)

  const confirmPanel = form.querySelector('[data-ppg-admin-confirm]') as HTMLElement
  expect(confirmPanel).toBeTruthy()
  expect(confirmPanel.getAttribute('role')).toBe('group')
  expect(confirmPanel.textContent).toContain(target.full_name)
  expect(submit.disabled).toBe(true)
  expect(fetchMock).not.toHaveBeenCalled()

  const confirmButton = form.querySelector('[data-ppg-confirm-submit]') as HTMLButtonElement
  fireEvent.click(confirmButton)

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/api/admin/consent')
  expect(init.method).toBe('POST')
  expect(JSON.parse(String(init.body))).toEqual({
    target_id: target.id,
    consent: 'false',
  })
  expect(
    within(form).getByText(thMessages.admin.states.busy),
  ).toBeTruthy()

  resolveFetch({ status: 200, json: async () => ({ ok: true, detail: 'ok' }) })
  await waitFor(() => {
    expect(within(form).getByText(thMessages.admin.users.consentSuccess)).toBeTruthy()
  })
  expect(refreshMock).toHaveBeenCalled()
  expect(within(form).queryByRole('alert')).toBeNull()
})

test('server denial keeps the action in the console with role=alert Thai copy', async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    status: 403,
    json: async () => ({ ok: false, detail: 'forbidden' }),
  })
  vi.stubGlobal('fetch', fetchMock)

  const roster = makeRoster()
  const { container } = renderConsole(roster)
  const form = container.querySelector('[data-ppg-admin-form="override"]') as HTMLFormElement
  const target = roster[0]

  fireEvent.change(container.querySelector('#admin_override_target_id') as HTMLInputElement, {
    target: { value: target.id },
  })
  fireEvent.click(form.querySelector('button[type=submit]') as HTMLButtonElement)
  fireEvent.click(form.querySelector('[data-ppg-confirm-submit]') as HTMLButtonElement)

  await waitFor(() => {
    expect(within(form).getByRole('alert').textContent).toBe(thMessages.admin.errors.denied)
  })
  expect(refreshMock).not.toHaveBeenCalled()
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/api/admin/override')
  expect(JSON.parse(String(init.body))).toEqual({ target_id: target.id })
})

test('role-change form sends the picker-selected target and new role after confirmation', async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    status: 200,
    json: async () => ({ ok: true, detail: 'ok' }),
  })
  vi.stubGlobal('fetch', fetchMock)

  const roster = makeRoster()
  const { container } = renderConsole(roster)
  const form = container.querySelector('[data-ppg-admin-form="role-change"]') as HTMLFormElement
  const teacher = roster[29]

  fireEvent.change(container.querySelector('#admin_target_picker') as HTMLSelectElement, {
    target: { value: teacher.id },
  })
  fireEvent.change(container.querySelector('#admin_new_role') as HTMLSelectElement, {
    target: { value: 'learner' },
  })
  fireEvent.click(form.querySelector('button[type=submit]') as HTMLButtonElement)
  expect(form.querySelector('[data-ppg-admin-confirm]')?.textContent).toContain(teacher.full_name)
  fireEvent.click(form.querySelector('[data-ppg-confirm-submit]') as HTMLButtonElement)

  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('/api/admin/role')
  expect(JSON.parse(String(init.body))).toEqual({
    target_id: teacher.id,
    new_role: 'learner',
  })
  await waitFor(() => {
    expect(within(form).getByText(thMessages.admin.users.roleSuccess)).toBeTruthy()
  })
})

test('editing a field after arming the inline confirmation disarms the stale action', () => {
  const { container } = renderConsole()
  const form = container.querySelector('[data-ppg-admin-form="consent"]') as HTMLFormElement
  const targetInput = container.querySelector('#admin_consent_target_id') as HTMLInputElement
  fireEvent.change(targetInput, { target: { value: '64110001-0001-0001-0001-000100010001' } })
  fireEvent.submit(form)
  expect(form.querySelector('[data-ppg-admin-confirm]')).toBeTruthy()

  fireEvent.change(targetInput, { target: { value: '64110002-0002-0002-0002-000200020002' } })
  expect(form.querySelector('[data-ppg-admin-confirm]')).toBeNull()

  fireEvent.submit(form)
  expect(form.querySelector('[data-ppg-admin-confirm]')?.textContent).toContain('64110002-0002-0002-0002-000200020002')
})
