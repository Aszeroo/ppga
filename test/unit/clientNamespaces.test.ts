import { test, expect } from 'vitest'

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import {
  FULL_CLIENT_MESSAGE_NAMESPACES,
  clientNamespacesForSuffix,
} from '../../lib/i18n/clientNamespaces'

const base = process.cwd()

const MAPPING: Array<[string, string[]]> = [
  ['', ['gallery']],
  ['login', ['login', 'shell']],
  ['logout', ['logout', 'shell']],
  ['change-password', ['changePassword', 'nav']],
  ['gallery', ['gallery', 'nav', 'shell', 'course', 'challenge']],
  ['badges', ['gallery']],
  ['course', ['gallery']],
  ['course/module-01', ['gallery', 'slides']],
  ['course/module-01/module-01-lesson-01', ['gallery', 'lessonPlayer']],
  ['course/module-01/mission', ['gallery']],
  ['course/module-01/practical', ['gallery']],
  ['course/module-01/review', ['gallery']],
  ['course/module-01/chapter-test/pre', []],
  ['admin/users', ['admin']],
  ['admin/provisioning', ['admin']],
  ['admin/publication', ['admin']],
  ['admin/audit', []],
  ['admin/export', []],
  ['teacher/progress', ['teacherProgress']],
  ['teacher/review', ['teacherProgress']],
  ['teacher/review/submission-1', ['review']],
  ['teacher/attendance', ['attendance']],
  ['teacher/students', ['studentAdmin', 'admin']],
  ['pre-test', []],
  ['post-test', []],
  ['survey', []],
  ['profile', []],
  ['leaderboard', []],
  ['content', []],
  ['health', []],
]

test('clientNamespacesForSuffix maps every route to only the namespaces its client components use', () => {
  for (const [suffix, expected] of MAPPING) {
    expect(clientNamespacesForSuffix(suffix), suffix).toEqual(expected)
  }
  // Leading/trailing slashes are normalized like the layout suffix helper.
  expect(clientNamespacesForSuffix('/course/module-01/')).toEqual(['gallery', 'slides'])
})

test('unknown routes keep the conservative full fallback (no raw-key leaks)', () => {
  for (const unknown of ['/x.y', 'course/module-01/extra/deep', 'admin/unknown', 'teacher/unknown', 'totally-new-route']) {
    expect(clientNamespacesForSuffix(unknown), unknown).toEqual([...FULL_CLIENT_MESSAGE_NAMESPACES])
  }
  expect(clientNamespacesForSuffix('course/module-01/chapter-test')).toEqual([])
  expect(FULL_CLIENT_MESSAGE_NAMESPACES).toHaveLength(15)
})

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

test('every client component useTranslations namespace is covered by at least one mapped route', () => {
  const files = [...walk(`${base}/app`), ...walk(`${base}/components`)].filter(
    (file) => file.endsWith('.tsx') || file.endsWith('.ts'),
  )
  const used = new Map<string, string[]>()
  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    if (!/^\s*['"]use client['"]/.test(src)) continue
    for (const match of src.matchAll(/useTranslations\(\s*['"]([^'"]+)['"]/g)) {
      const root = match[1].split('.')[0]
      const list = used.get(root) ?? []
      list.push(file.slice(base.length + 1))
      used.set(root, list)
    }
  }
  expect(used.size).toBeGreaterThan(0)

  const covered = new Set<string>()
  for (const [suffix] of MAPPING) {
    for (const ns of clientNamespacesForSuffix(suffix)) covered.add(ns)
  }
  // The representative suffixes cover the complete fallback list too.
  expect([...covered].sort()).toEqual([...FULL_CLIENT_MESSAGE_NAMESPACES].sort())
  for (const [namespace, sources] of used) {
    expect(covered.has(namespace), `${namespace} used by ${sources.join(', ')}`).toBe(true)
  }
})

test('layout wires the per-route filter before getMessages and keeps its route guards', () => {
  const layout = readFileSync(`${base}/app/[locale]/layout.tsx`, 'utf8')
  expect(layout).toContain("import { clientNamespacesForSuffix } from '../../lib/i18n/clientNamespaces'")
  expect(layout).toContain('clientNamespacesForSuffix(suffix)')
  expect(layout.indexOf('clientNamespacesForSuffix(suffix)')).toBeLessThan(layout.indexOf('await getMessages()'))
  expect(layout).toContain("jar.get('x-ppga-path')")
  expect(layout).toContain('notFound()')
  expect(layout).toContain('routeLocale')
})

test('routing Link defaults prefetch to false while keeping the pathname table', () => {
  const routing = readFileSync(`${base}/lib/i18n/routing.ts`, 'utf8')
  expect(routing).toContain('createElement(navigation.Link')
  expect(routing).toContain('prefetch: props.prefetch ?? false')
  expect(routing).toContain('export const routing = defineRouting({')
  expect(routing).toContain("'/course': '/course'")
  expect(routing).toContain("'/teacher/students': '/teacher/students'")
  expect(routing).toContain('export const { usePathname, useRouter } = navigation')
  expect(routing).toContain("export type AppHref = Parameters<typeof Link>[0]['href']")
  const notFound = readFileSync(`${base}/app/not-found.tsx`, 'utf8')
  expect(notFound).not.toMatch(/<Link(?![^>]*prefetch=\{false\})/)
})
