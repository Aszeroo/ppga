import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * Phase 0 task 9 (ADMIN-01) static guards (CI without a database): the admin
 * subtree has a server-side role gate that short-circuits children; each
 * `/api/admin/*`, publication and export route enforces the explicit server
 * role gate before its RPC; admin libs/routes return stable safe detail
 * tokens (never raw `permission_denied: ppg_*` / SQL messages); admin pages
 * no longer render raw backend detail; and the Thai messages carry the gate
 * and error copy.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('admin subtree layout: server-side role gate reads the path + own profile and denies without children', () => {
  const layout = read('app/[locale]/admin/layout.tsx')
  expect(layout).toContain("import 'server-only'")
  expect(layout).toContain("export const dynamic = 'force-dynamic'")
  expect(layout).toContain("import { headers } from 'next/headers'")
  expect(layout).toContain("jar.get('x-ppga-path')")
  expect(layout).toContain("import { readOwnProfile } from '../../../lib/sup/profile'")
  expect(layout).toContain('adminPathRequirement(pathname)')
  expect(layout).toContain('canAccessAdminPath(role, pathname)')
  expect(layout).toContain('data-ppg-admin-state="denied"')
  expect(layout).toContain('<h1')
  expect(layout).toContain('role="alert"')
  expect(layout).toContain("t('gate.adminDenied')")
  expect(layout).toContain("t('gate.staffDenied')")
  expect(layout).toContain("t('gate.backHome')")
  // The denial branch returns before children are rendered; the layout never
  // imports or calls the admin RPC libs itself.
  const denialIndex = layout.indexOf('if (!canAccessAdminPath(role, pathname))')
  const childrenIndex = layout.indexOf('return <>{children}</>')
  expect(denialIndex).toBeGreaterThan(-1)
  expect(childrenIndex).toBeGreaterThan(denialIndex)
  expect(layout).not.toContain('listUsersViaRpc')
  expect(layout).not.toContain('readAuditViaTable')
  expect(layout).not.toContain('previewExportViaRpc')
  expect(layout).not.toContain('readCourseMapViaRpc')
})

test('admin-only API routes enforce callerRoleGate(admin) before the RPC', () => {
  for (const [file, rpc] of [
    ['app/api/admin/users/route.ts', 'listUsersViaRpc'],
    ['app/api/admin/audit/route.ts', 'readAuditViaTable'],
    ['app/api/admin/role/route.ts', 'changeRoleViaRpc'],
    ['app/api/admin/consent/route.ts', 'setConsentViaRpc'],
    ['app/api/admin/override/route.ts', 'unlockOverrideViaRpc'],
    ['app/api/curriculum/publication/route.ts', 'togglePublicationViaRpc'],
  ] as const) {
    const route = read(file)
    expect(route, file).toContain("callerRoleGate('admin')")
    expect(route, file).toContain(rpc)
    const gateIndex = route.indexOf('await callerRoleGate')
    expect(gateIndex, file).toBeGreaterThan(-1)
    expect(route.indexOf(`await ${rpc}`), file).toBeGreaterThan(gateIndex)
  }
})

test('publication mutation stays admin-only and rejects teachers/learners before the RPC', () => {
  const route = read('app/api/curriculum/publication/route.ts')
  expect(route).toContain('rejectCrossOrigin')
  expect(route).toContain("callerRoleGate('admin')")
  expect(route).not.toContain("callerRoleGate('staff')")
  expect(route).toContain('gateFailureResponse')
  expect(route).toContain("detail: 'invalid_input'")
})

test('provisioning route keeps its explicit staff gate and safe detail tokens', () => {
  const route = read('app/api/admin/provision/route.ts')
  expect(route).toContain('provisionGate()')
  expect(route).toContain("detail: gate.kind === 'denied' ? 'forbidden' : gate.kind")
  expect(route).not.toContain('SUP_SERVICE_ROLE_KEY missing')
  expect(route).not.toContain('the JWT role claim decides')
  expect(route).toContain("detail: hasAny ? 'ok' : 'empty'")
})

test('export routes enforce the staff (admin|teacher) gate before the RPC', () => {
  for (const [file, rpc] of [
    ['app/api/export/research/route.ts', 'runExportViaRpc'],
    ['app/api/export/preview/route.ts', 'previewExportViaRpc'],
    ['app/api/export/pdf/route.ts', 'runPdfSummaryViaRpc'],
  ] as const) {
    const route = read(file)
    expect(route, file).toContain("callerRoleGate('staff')")
    expect(route, file).toContain('gateStateResponse')
    const gateIndex = route.indexOf('await callerRoleGate')
    expect(gateIndex, file).toBeGreaterThan(-1)
    expect(route.indexOf(`await ${rpc}`), file).toBeGreaterThan(gateIndex)
  }
})

test('admin libs return stable safe detail tokens (no raw RPC/SQL error text)', () => {
  const files = [
    'lib/sup/admin.ts',
    'lib/sup/curriculum.ts',
    'lib/sup/export.ts',
    'lib/sup/pdfSummary.ts',
    'lib/sup/provision.ts',
  ]
  for (const file of files) {
    const src = read(file)
    expect(src, file).not.toContain('permission_denied: ${')
    expect(src, file).not.toContain('detail: error.message')
    expect(src, file).not.toContain('detail: message')
    expect(src, file).not.toContain('NEXT_PUBLIC_SUP_* missing')
  }
  const admin = read('lib/sup/admin.ts')
  expect(admin).toContain("detail: 'forbidden'")
  expect(admin).toContain("detail: 'error'")
  const curriculum = read('lib/sup/curriculum.ts')
  expect(curriculum).toContain("detail: 'forbidden'")
  expect(curriculum).toContain("detail: 'invalid_state'")
  expect(curriculum).toContain("detail: 'not_found'")
  const provision = read('lib/sup/provision.ts')
  expect(provision).toContain("detail: 'forbidden'")
})

test('admin pages and client surface do not render raw backend detail', () => {
  for (const file of [
    'app/[locale]/admin/users/page.tsx',
    'app/[locale]/admin/audit/page.tsx',
    'app/[locale]/admin/publication/page.tsx',
    'app/[locale]/admin/export/page.tsx',
  ]) {
    const page = read(file)
    expect(page, file).not.toContain('{state.detail}')
    expect(page, file).not.toContain('{preview.detail}')
    expect(page, file).not.toContain('{state.detail ??')
  }
  const provisioning = read('app/[locale]/admin/provisioning/ProvisioningClient.tsx')
  expect(provisioning).not.toContain('state.detail')
  expect(provisioning).not.toContain('HTTP ${res.status}')
  expect(provisioning).not.toContain('network error')
  expect(provisioning).toContain("t('errors.error')")
  expect(provisioning).toContain("t('errors.network')")
  expect(provisioning).toContain('canViewUsers')

  // Provisoning is a server entry point (layout gate + role-aware link) above
  // the client forms.
  const provisioningPage = read('app/[locale]/admin/provisioning/page.tsx')
  expect(provisioningPage).toContain('readOwnProfile')
  expect(provisioningPage).toContain('ProvisioningClient')
  expect(provisioningPage).toContain("export const dynamic = 'force-dynamic'")
})

test('export/provisioning pages only render the admin-only users link for admins', () => {
  const exportPage = read('app/[locale]/admin/export/page.tsx')
  expect(exportPage).toContain("import { readOwnProfile }")
  expect(exportPage).toContain("role === 'admin'")
  expect(exportPage).toContain('{isAdmin ? (')
  const provisioning = read('app/[locale]/admin/provisioning/ProvisioningClient.tsx')
  expect(provisioning).toContain('{canViewUsers ? (')
  const provisioningPage = read('app/[locale]/admin/provisioning/page.tsx')
  expect(provisioningPage).toContain("role === 'admin'")
})

test('Nav teacher list carries no admin destinations (admin-only links stay admin-only)', () => {
  const nav = read('components/Nav.tsx')
  const teacherStart = nav.indexOf('teacher: [')
  const adminStart = nav.indexOf('admin: [')
  expect(teacherStart).toBeGreaterThan(-1)
  expect(adminStart).toBeGreaterThan(teacherStart)
  const teacherBlock = nav.slice(teacherStart, adminStart)
  expect(teacherBlock).not.toContain('/admin/')
  const adminBlock = nav.slice(adminStart, nav.indexOf('] as NavItem[]', adminStart))
  for (const route of ['/admin/publication', '/admin/export', '/admin/users', '/admin/provisioning', '/admin/audit']) {
    expect(adminBlock).toContain(route)
  }
  const learnerStart = nav.indexOf('learner: [')
  const learnerBlock = nav.slice(learnerStart, teacherStart)
  expect(learnerBlock).not.toContain('/admin/')
})

test('Thai messages carry the gate and error copy keys, all non-empty', () => {
  type Messages = { admin: { gate: Record<string, string>; errors: Record<string, string> } }
  const th = JSON.parse(read('messages/th.json')) as Messages
  for (const group of [th.admin.gate, th.admin.errors]) {
    const keys = Object.keys(group)
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(String(group[key]).trim().length, key).toBeGreaterThan(0)
      expect(String(group[key]), key).not.toContain('permission_denied')
    }
  }
  for (const key of ['title', 'adminDenied', 'staffDenied', 'unauthorized', 'notConfigured', 'backHome', 'backProfile', 'backLogin']) {
    expect(th.admin.gate[key], key).toBeTruthy()
  }
  for (const key of ['denied', 'error', 'unauthorized', 'notConfigured', 'network', 'empty', 'invalidInput']) {
    expect(th.admin.errors[key], key).toBeTruthy()
  }
  // API routes never return the raw zod issue list to the browser.
  for (const file of [
    'app/api/admin/users/route.ts',
    'app/api/admin/role/route.ts',
    'app/api/admin/consent/route.ts',
    'app/api/admin/override/route.ts',
    'app/api/curriculum/publication/route.ts',
  ]) {
    const route = read(file)
    expect(route, file).toContain("detail: 'invalid_input'")
    expect(route, file).not.toContain('parsed.error.issues')
  }
})
