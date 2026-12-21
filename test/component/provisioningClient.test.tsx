/**
 * @vit-environment jsdom
 */
import { vi, afterEach, test, expect } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: () => undefined, refresh: () => undefined }),
  usePathname: () => undefined,
  redirect: () => undefined,
  permanentRedirect: () => undefined,
}) as never)

import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'

import { ProvisioningClient } from '../../app/[locale]/admin/provisioning/ProvisioningClient'
import thMessages from '../../messages/th.json'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderClient(existingHandles: string[] = []) {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <ProvisioningClient canViewUsers={false} existingHandles={existingHandles} />
    </NextIntlClientProvider>,
  )
}

const submitRoster = () => {
  const rosterForm = document.querySelector('[data-ppg-provision-form="roster"]') as HTMLFormElement
  expect(rosterForm).toBeTruthy()
  fireEvent.submit(rosterForm)
}

const submitSingle = () => {
  const singleForm = document.querySelector('[data-ppg-provision-form="single"]') as HTMLFormElement
  expect(singleForm).toBeTruthy()
  fireEvent.submit(singleForm)
}

test('provisioning forms: distinct button labels, Thai help/template, hidden admin link for teachers', () => {
  const { getByRole, queryByRole, container } = renderClient()
  const rosterButton = container.querySelector('[data-ppg-provision-form="roster"] button[type="submit"]')
  const singleButton = container.querySelector('[data-ppg-provision-form="single"] button[type="submit"]')
  expect(rosterButton?.textContent).toBe(thMessages.admin.provisioning.submitRoster)
  expect(singleButton?.textContent).toBe(thMessages.admin.provisioning.submitSingle)
  expect(rosterButton?.textContent).not.toBe(singleButton?.textContent)
  expect(container.textContent).toContain(thMessages.admin.provisioning.help)
  expect(container.textContent).toContain(thMessages.admin.provisioning.template)
  expect(queryByRole('link', { name: thMessages.admin.provisioning.linkUsers })).toBeNull()
  expect(getByRole('heading', { level: 1 }).textContent).toBe(thMessages.admin.provisioning.title)
})

test('roster preview shows valid/invalid/duplicate counts before submit (including existing handles)', () => {
  const { container } = renderClient(['64110002'])
  const textarea = container.querySelector('#provision_roster') as HTMLTextAreaElement
  fireEvent.change(textarea, {
    target: {
      value: '64110001 Lew A.\n64110002 Sam B.\nbad! Name\n64110001 Dup',
    },
  })
  const summary = container.querySelector('[data-ppg-provision-preview-summary="roster"]')
  // 1 ready + 2 duplicate (existing + within paste) + 1 malformed
  expect(summary?.textContent).toContain('1')
  expect(summary?.textContent).toContain('2')
  expect(container.querySelectorAll('[data-ppg-provision-line-status="created"]')).toHaveLength(1)
  expect(container.querySelectorAll('[data-ppg-provision-line-status="duplicate"]')).toHaveLength(2)
  expect(container.querySelectorAll('[data-ppg-provision-line-status="malformed"]')).toHaveLength(1)
  expect((container.querySelector('#provision_roster_counter')?.textContent ?? '').length).toBeGreaterThan(0)
})

test('over-long roster shows the visible cap error and never opens confirm', () => {
  const { container } = renderClient()
  const textarea = container.querySelector('#provision_roster') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: 'a'.repeat(8193) } })
  submitRoster()
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(thMessages.admin.provisioning.tooLong)
  expect(container.querySelector('[data-ppg-provision-confirm]')).toBeNull()
})

test('whitespace-only single values fail client validation with no fetch', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const { container } = renderClient()
  const id = container.querySelector('#provision_student_id') as HTMLInputElement
  const name = container.querySelector('#provision_full_name') as HTMLInputElement
  fireEvent.change(id, { target: { value: '   ' } })
  fireEvent.change(name, { target: { value: '   ' } })
  submitSingle()
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(thMessages.admin.errors.invalidInput)
  expect(container.querySelector('[data-ppg-provision-confirm]')).toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
})

test('submit opens a confirmation with counts before any create; cancel closes it', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderClient(['64110002'])
  const textarea = container.querySelector('#provision_roster') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: '64110001 Lew A.\n64110002 Sam B.' } })
  submitRoster()

  const confirm = container.querySelector('[data-ppg-provision-confirm="roster"]')
  expect(confirm).toBeTruthy()
  expect(confirm?.textContent).toContain(thMessages.admin.provisioning.confirmTitle)
  expect(fetchMock).not.toHaveBeenCalled()
  expect(container.querySelector('[data-ppg-provision-handout]')).toBeNull()

  fireEvent.click(getByRole('button', { name: thMessages.admin.provisioning.cancel }))
  expect(container.querySelector('[data-ppg-provision-confirm]')).toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
})

test('confirmed create posts once and shows the printable handout only after success', async () => {
  const fetchMock = vi.fn(async () => ({
    json: async () => ({
      status: 'ok',
      lines: [
        { student_id: '64110001', full_name: 'Lew A.', result: 'created', temp_password: 'Temp#Pass2345' },
        { student_id: '64110002', full_name: 'Sam B.', result: 'duplicate' },
      ],
    }),
  }))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderClient(['64110002'])
  const textarea = container.querySelector('#provision_roster') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: '64110001 Lew A.\n64110002 Sam B.' } })
  submitRoster()
  expect(container.querySelector('[data-ppg-provision-handout]')).toBeNull()

  fireEvent.click(getByRole('button', { name: thMessages.admin.provisioning.confirmCreate }))

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(init.method).toBe('POST')
  expect(String(init.body)).toContain('64110001')

  await waitFor(() => expect(container.querySelector('[data-ppg-provision-handout]')).toBeTruthy())
  const handout = container.querySelector('[data-ppg-provision-handout]')
  expect(handout?.textContent).toContain('Temp#Pass2345')
  expect(handout?.textContent).toContain('64110001')
  expect(container.querySelector('[data-ppg-provision-confirm]')).toBeNull()
  const report = container.querySelector('[data-ppg-provision-report]')
  expect(report?.textContent).not.toContain('Temp#Pass2345')
})

test('failed create shows the error copy and never renders the handout', async () => {
  const fetchMock = vi.fn(async () => ({
    json: async () => ({ status: 'denied' }),
  }))
  vi.stubGlobal('fetch', fetchMock)
  const { container, getByRole } = renderClient()
  const textarea = container.querySelector('#provision_roster') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: '64110001 Lew A.' } })
  submitRoster()
  fireEvent.click(getByRole('button', { name: thMessages.admin.provisioning.confirmCreate }))
  await waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toBe(thMessages.admin.provisioning.states.denied))
  expect(container.querySelector('[data-ppg-provision-handout]')).toBeNull()
})

test('editing the roster after arming confirmation clears the stale confirmation', () => {
  const { container } = renderClient()
  const textarea = container.querySelector('#provision_roster') as HTMLTextAreaElement
  fireEvent.change(textarea, { target: { value: '64110001 Lew A.' } })
  const rosterForm = container.querySelector('[data-ppg-provision-form="roster"]') as HTMLFormElement
  fireEvent.submit(rosterForm)
  expect(container.querySelector('[data-ppg-provision-confirm]')).toBeTruthy()

  fireEvent.change(textarea, { target: { value: '64110002 Sam B.' } })
  expect(container.querySelector('[data-ppg-provision-confirm]')).toBeNull()
})
