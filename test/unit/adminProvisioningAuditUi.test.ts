import { test, expect } from 'vitest'

import { readFileSync } from 'node:fs'

import thMessages from '../../messages/th.json'

/**
 * Phase 1 ADMIN-05 / ADMIN-06 static guards (CI without a database): the
 * provisioning preview/confirm/handout gating and audited rejected lines, the
 * rebuilt audit view (Thai mapping, Bangkok time, labelled scroll region,
 * filters/pagination, no raw JSON), the login-gated health page with clean
 * copy, and neutral staff profile copy without the stale review card.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')
const messages = thMessages as {
  admin: {
    audit: Record<string, unknown>
    provisioning: Record<string, unknown>
  }
  health: Record<string, unknown>
  profile: Record<string, unknown>
}

test('ADMIN-05: roster route audits rejected lines with a real null target and create failures', () => {
  const route = read('app/api/admin/provision/route.ts')
  expect(route).toContain('provisionFinalizeViaRpc(null, line.student_id, line.full_name, verdict)')
  expect(route).toContain("provisionFinalizeViaRpc(null, line.student_id, line.full_name, 'malformed')")
  expect(route).not.toContain('void audit')

  const provisionLib = read('lib/sup/provision.ts')
  expect(provisionLib).toContain('p_target_id: targetId,')
  expect(provisionLib).not.toContain('targetId ?? undefined')
})

test('ADMIN-05: provisioning page passes existing handles; client previews, confirms and gates the handout', () => {
  const page = read('app/[locale]/admin/provisioning/page.tsx')
  expect(page).toContain('existingHandles')
  expect(page).toContain('existingHandles={handles}')
  expect(page).toContain('readOwnProfile')

  const client = read('app/[locale]/admin/provisioning/ProvisioningClient.tsx')
  expect(client).toContain('previewRoster')
  expect(client).toContain('previewSingle')
  expect(client).toContain("data-ppg-provision-form=\"roster\"")
  expect(client).toContain("data-ppg-provision-form=\"single\"")
  expect(client).toContain("t('provisioning.submitRoster')")
  expect(client).toContain("t('provisioning.submitSingle')")
  expect(client).not.toContain("t('provisioning.submit')")
  expect(client).toContain('data-ppg-provision-preview-summary="roster"')
  expect(client).toContain("t('provisioning.previewSummary'")
  expect(client).toContain("t('provisioning.tooLong')")
  expect(client).toContain('data-ppg-provision-confirm')
  expect(client).toContain("t('provisioning.confirmCreate')")
  expect(client).toContain('disabled={busy}')
  expect(client).toContain('const handoutLines = succeeded && lines ? lines : []')
  expect(client).toContain('data-ppg-provision-handout="true"')
  expect(client).not.toContain('maxLength={8192}')
  expect(client).toContain('ROSTER_MAX_CHARS')
  // Phase 0 guard invariants stay intact.
  expect(client).not.toContain('state.detail')
  expect(client).toContain("t('errors.error')")
  expect(client).toContain("t('errors.network')")
  expect(client).toContain('{canViewUsers ? (')

  const studentAdmin = read('components/StudentAdmin.tsx')
  expect(studentAdmin).toContain('previewRoster')
  expect(studentAdmin).toContain('previewSingle')
  expect(studentAdmin).toContain("tProv('submitRoster')")
  expect(studentAdmin).toContain("tProv('submitSingle')")
  expect(studentAdmin).not.toContain("tProv('submit')")
  expect(studentAdmin).toContain('data-ppg-provision-handout="true"')
  expect(studentAdmin).toContain('disabled={addBusy}')

  for (const key of [
    'help', 'templateLabel', 'template', 'charCount', 'tooLong', 'submitRoster',
    'submitSingle', 'previewTitle', 'previewSummary', 'previewLine',
    'confirmTitle', 'confirmSummary', 'confirmCreate', 'cancel', 'handoutTitle',
  ]) {
    expect(messages.admin.provisioning[key], `admin.provisioning.${key}`).toBeTruthy()
  }
})

test('ADMIN-06: audit page maps Thai copy, formats Bangkok time, labels the scroll region and avoids raw JSON', () => {
  const page = read('app/[locale]/admin/audit/page.tsx')
  expect(page).toContain('readAuditViaTable')
  expect(page).toContain('formatAuditTime')
  expect(page).toContain('parseAuditQuery')
  expect(page).toContain('filterAuditEvents')
  expect(page).toContain('paginateAuditEvents')
  expect(page).toContain('auditDetailEntries')
  expect(page).not.toContain('JSON.stringify')
  expect(page).not.toContain('{state.detail}')
  expect(page).not.toContain('SUP_SERVICE_ROLE_KEY')
  expect(page).toContain('<h1')
  expect(page).toContain('<th scope="col">')
  expect(page).toContain('role="region"')
  expect(page).toContain("aria-label={t('audit.tableLabel')}")
  expect(page).toContain('className="ppg-table-wrap ppg-audit-table-wrap"')
  expect(page).toContain('method="get"')
  expect(page).toContain('name="action"')
  expect(page).toContain('name="date"')
  expect(page).toContain('name="limit"')
  expect(page).toContain('name="page"')
  expect(page).toContain('<dl className="ppg-audit-details">')
  expect(page).toContain('<time dateTime={event.created_at}>')

  for (const key of [
    'sub', 'filtersLabel', 'actionLabel', 'allActions', 'dateLabel', 'limitLabel',
    'apply', 'reset', 'tableLabel', 'resultCount', 'pageStatus', 'paginationLabel',
    'prev', 'next', 'emptyFiltered', 'unknownAction', 'unknownTarget', 'detailsEmpty',
  ]) {
    expect(messages.admin.audit[key], `admin.audit.${key}`).toBeTruthy()
  }
  const audit = messages.admin.audit as {
    actions: Record<string, string>
    fields: Record<string, string>
    values: Record<string, string>
    targets: Record<string, string>
  }
  expect(Object.keys(audit.actions).length).toBeGreaterThanOrEqual(11)
  expect(Object.keys(audit.fields).length).toBeGreaterThanOrEqual(30)
  expect(Object.keys(audit.values).length).toBeGreaterThanOrEqual(5)
  expect(Object.keys(audit.targets).length).toBeGreaterThanOrEqual(5)

  const css = read('app/styles/pages.css')
  expect(css).toContain('.ppg-audit-table')
  expect(css).toContain('min-width: 720px')
  expect(css).toContain('overflow-wrap: anywhere')
})

test('ADMIN-06 D3: health page needs a session, shows Thai status copy and never leaks raw ok/true', () => {
  const mw = read('middleware.ts')
  expect(mw).toContain("'/health'")
  expect(mw).toContain("publicApiPaths = new Set(['/api/auth/login', '/api/auth/logout', '/api/health'])")

  const healthPage = read('app/[locale]/health/page.tsx')
  expect(healthPage).not.toContain('{result.status}')
  expect(healthPage).not.toContain('{result.detail}')
  expect(healthPage).toContain('connectivityOk')
  expect(healthPage).toContain('connectivityError')
  expect(healthPage).toContain('connectivityNotConfigured')
  expect(healthPage).toContain("t('privacyNote')")
  expect(healthPage).toContain('<h1')

  const healthLib = read('lib/sup/health.ts')
  expect(healthLib).not.toContain('String(data[0].ok)')
  expect(healthLib).not.toContain('detail: error.message')
  expect(healthLib).toContain('database_unreachable')
  expect(healthLib).toContain('fetch failed')
  expect(healthLib).toContain('no rows')

  const api = read('app/api/health/route.ts')
  expect(api).toContain('NextResponse.json({ status: result.status, detail: result.detail })')
  for (const key of ['connectivityOk', 'connectivityError', 'connectivityNotConfigured', 'privacyNote', 'statusOk', 'statusDown', 'statusNotConfigured']) {
    expect(messages.health[key], `health.${key}`).toBeTruthy()
  }
})

test('ADMIN-06 profile: neutral staff copy and no stale review card on the staff home', () => {
  const profile = read('app/[locale]/profile/page.tsx')
  expect(profile).not.toContain("tAdmin('users.studentId')")
  expect(profile).toContain("t('accountId')")
  expect(profile).toContain("t('editLabel')")
  expect(profile).toContain('<h1')

  const lead = messages.profile.heroTitle
  expect(typeof lead).toBe('string')
  expect(lead).toBeTruthy()
  // The learner-only word must not be the profile title for staff.
  expect(String(lead)).not.toContain('\u0e1c\u0e39\u0e49\u0e40\u0e23\u0e35\u0e22\u0e19')
  expect(messages.profile.accountId).toBeTruthy()

  const home = read('app/[locale]/page.tsx')
  expect(home).not.toContain('/teacher/review')
  expect(home).not.toContain("key: 'review'")
  expect(home).not.toContain("tNav('reviewQueue')")
  expect(home).toContain("href: '/teacher/students'")
})

test('D4: admin nav stays unchanged (e2e-proven exact ten-item set)', () => {
  const nav = read('components/Nav.tsx')
  const adminStart = nav.indexOf('admin: [')
  const adminBlock = nav.slice(adminStart, nav.indexOf('] as NavItem[]', adminStart))
  expect(adminBlock).not.toContain('/teacher/students')
  for (const route of ['/admin/publication', '/admin/export', '/admin/users', '/admin/provisioning', '/admin/audit', '/health', '/profile']) {
    expect(adminBlock).toContain(route)
  }
})
