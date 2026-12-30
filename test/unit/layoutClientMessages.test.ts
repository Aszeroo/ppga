import { test, expect } from 'vitest'

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * PERF-01 regression: the locale layout must ship the FULL client message
 * subset on every request. Next layouts persist across client-side Link
 * navigations, so a pathname-scoped message subset leaves later soft
 * navigations without the namespaces they need (raw keys on screen).
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')
const layout = read('app/[locale]/layout.tsx')
const provider = read('components/ClientIntlProvider.tsx')

const listMatch = layout.match(/const CLIENT_MESSAGE_NAMESPACES = \[([\s\S]*?)\] as const/)
const layoutNamespaces = [...(listMatch?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1])

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

test('layout carries the complete 16-namespace client message subset', () => {
  expect(listMatch).not.toBeNull()
  expect(layoutNamespaces).toEqual([
    'gallery',
    'review',
    'login',
    'logout',
    'changePassword',
    'admin',
    'studentAdmin',
    'nav',
    'shell',
    'course',
    'challenge',
    'lessonPlayer',
    'slides',
    'attendance',
    'teacherProgress',
    'games',
  ])
  expect(new Set(layoutNamespaces).size).toBe(layoutNamespaces.length)
})

test('every CLIENT_MESSAGE_NAMESPACES entry exists in messages/th.json', () => {
  const th = JSON.parse(read('messages/th.json')) as Record<string, unknown>
  expect(layoutNamespaces).toHaveLength(16)
  for (const namespace of layoutNamespaces) {
    expect(th[namespace], namespace).toBeTruthy()
    expect(typeof th[namespace], namespace).toBe('object')
  }
})

test('every client component useTranslations namespace is in the layout list', () => {
  const files = [...walk(`${base}/app`), ...walk(`${base}/components`)].filter(
    (file) => file.endsWith('.tsx') || file.endsWith('.ts'),
  )
  const used = new Map<string, string[]>()
  for (const file of files) {
    const src = readFileSync(file, 'utf8')
    if (!/^\s*['"]use client['"]/.test(src)) continue
    for (const match of src.matchAll(/useTranslations\(\s*['"]([^'"]+)['"]/g)) {
      const root = match[1].split('.')[0]
      const sources = used.get(root) ?? []
      sources.push(file.slice(base.length + 1))
      used.set(root, sources)
    }
  }
  expect(used.size).toBeGreaterThan(0)
  for (const [namespace, sources] of used) {
    expect(layoutNamespaces, `${namespace} used by ${sources.join(', ')}`).toContain(namespace)
  }
})

test('layout does not subset client messages by pathname and wires the fallback', () => {
  expect(layout).not.toContain('clientNamespacesForSuffix')
  expect(layout).not.toContain('clientNamespaces')
  const start = layout.indexOf('const clientMessages')
  expect(start).toBeGreaterThan(-1)
  const block = layout.slice(start, layout.indexOf('const jar = await headers()'))
  expect(block).toContain('CLIENT_MESSAGE_NAMESPACES.flatMap')
  expect(block).not.toMatch(/suffix|pathname|jar\.get/)
  expect(layout).toContain("import { ClientIntlProvider } from '../../components/ClientIntlProvider'")
  expect(layout).toContain('<ClientIntlProvider locale={locale} messages={clientMessages}>')
  // The fallback function must live in the Client Component (Next rejects
  // function props passed from a Server Component across the RSC boundary).
  expect(provider).toMatch(/^\s*['"]use client['"]/)
  expect(provider).toContain("import { humanReadableFallback } from '../lib/i18n/fallbackText'")
  expect(provider).toContain('getMessageFallback={({ key, namespace }) => humanReadableFallback(key, namespace)}')
  expect(provider).toContain('timeZone="Asia/Bangkok"')
  expect(read('lib/i18n/request.ts')).toContain("timeZone: 'Asia/Bangkok'")
  // Suffix still drives the frame decisions.
  expect(layout).toContain('const suffix = localePathSuffix(pathname, locale)')
  expect(layout).toContain('isStandaloneScreen(suffix)')
  expect(layout).toContain('activeSection={suffix}')
  expect(layout).toContain('notFound()')
  expect(layout).toContain('routeLocale')
})
