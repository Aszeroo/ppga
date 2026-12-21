import { test, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

import manifest from '../../app/manifest'
import robots from '../../app/robots'
import sitemap from '../../app/sitemap'
import { isPublicAssetPath } from '../../lib/routePath'

const base = process.cwd()
const ORIGIN = 'https://ppga.vercel.app'

function hasThai(text: string | undefined): boolean {
  if (!text) return false
  return [...text].some((ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code >= 0x0e00 && code <= 0x0e7f
  })
}

test('app/icon.svg is a real inline SVG asset (no external references or binary)', () => {
  const path = `${base}/app/icon.svg`
  expect(existsSync(path)).toBe(true)
  const svg = readFileSync(path, 'utf8')
  expect(svg.trimStart().startsWith('<svg')).toBe(true)
  expect(svg).toContain('viewBox="0 0 64 64"')
  expect(svg).toContain('<rect')
  expect(svg).toContain('<path')
  expect(svg).not.toMatch(/(?:href|src)=/)
  expect(svg).not.toContain('<script')
  expect(svg).not.toContain('<image')
})

test('robots.ts allows /login and disallows authenticated routes + API', () => {
  const result = robots()
  expect(Array.isArray(result.rules)).toBe(false)
  const rule = result.rules as Exclude<typeof result.rules, unknown[]>
  expect(rule.userAgent).toBe('*')
  expect(rule.allow).toEqual(expect.arrayContaining(['/', '/login']))
  for (const disallowed of ['/api/', '/course', '/admin', '/teacher', '/profile', '/change-password']) {
    expect(rule.disallow, disallowed).toEqual(expect.arrayContaining([disallowed]))
  }
  expect(result.sitemap).toBe(`${ORIGIN}/sitemap.xml`)
  expect(result.host).toBe(ORIGIN)
})

test('sitemap.ts lists only the public login URL on the production origin', () => {
  expect(sitemap()).toEqual([
    {
      url: `${ORIGIN}/login`,
      changeFrequency: 'monthly',
      priority: 1,
    },
  ])
})

test('manifest.ts has a Thai name/lang, standalone display and existing icons', () => {
  const result = manifest()
  expect(result.name).toContain('PPGA')
  expect(hasThai(result.name)).toBe(true)
  expect(hasThai(result.description)).toBe(true)
  expect(result.short_name).toBe('PPGA')
  expect(result.lang).toBe('th')
  expect(result.dir).toBe('ltr')
  expect(result.display).toBe('standalone')
  expect(result.background_color).toMatch(/^#[0-9a-f]{6}$/i)
  expect(result.theme_color).toMatch(/^#[0-9a-f]{6}$/i)
  const sources = (result.icons ?? []).map((icon) => icon.src)
  expect(sources).toContain('/icon.svg')
  expect(sources.length).toBeGreaterThan(1)
  for (const src of sources) {
    // Every icon is either the root icon file or an asset already shipped.
    const file = src === '/icon.svg' ? `${base}/app/icon.svg` : `${base}/public${src}`
    expect(existsSync(file), src).toBe(true)
  }
})

test('all metadata file paths pass the middleware public-asset allowlist', () => {
  for (const path of ['/icon.svg', '/robots.txt', '/sitemap.xml', '/manifest.webmanifest']) {
    expect(isPublicAssetPath(path), path).toBe(true)
  }
})
