import { test, expect } from 'vitest'

import { readFileSync } from 'node:fs'

/**
 * PERF-01 prefetch guard: every internal link opts out of Next's viewport
 * prefetch. App links ride the routing wrapper default; the two raw
 * `next/link` error boundaries must pass `prefetch={false}` explicitly.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('routing Link defaults prefetch to false while keeping the pathname table', () => {
  const routing = read('lib/i18n/routing.ts')
  expect(routing).toContain('createElement(navigation.Link')
  expect(routing).toContain('prefetch: props.prefetch ?? false')
  expect(routing).toContain('export const routing = defineRouting({')
  expect(routing).toContain("'/course': '/course'")
  expect(routing).toContain("'/gallery': '/gallery'")
  expect(routing).toContain("'/teacher/students': '/teacher/students'")
  expect(routing).toContain("'/admin/arcade': '/admin/arcade'")
  expect(routing).toContain("'/admin/arcade/[gameKey]': '/admin/arcade/[gameKey]'")
  expect(routing).toContain('export const { usePathname, useRouter } = navigation')
  expect(routing).toContain("export type AppHref = Parameters<typeof Link>[0]['href']")
})

test('raw next/link call sites opt out of prefetch', () => {
  for (const file of [
    'app/[locale]/error.tsx',
    'app/global-error.tsx',
    'app/not-found.tsx',
  ]) {
    const src = read(file)
    expect(src, file).toContain("import Link from 'next/link'")
    const tags = [...src.matchAll(/<Link\b[^>]*>/g)].map((match) => match[0])
    expect(tags.length, file).toBeGreaterThan(0)
    for (const tag of tags) {
      expect(tag, `${file}: ${tag}`).toContain('prefetch={false}')
    }
  }
})
