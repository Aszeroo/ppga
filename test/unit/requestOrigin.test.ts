import { describe, expect, test } from 'vitest'

import {
  isExportRequestOriginAllowed,
  isRequestOriginAllowed,
  normalizeOrigin,
  parseAllowedOrigins,
  type OriginRequestInfo,
} from '../../lib/requestOrigin'

/**
 * Ticket #63: the Origin decision table. Legitimate same-origin browser
 * requests pass; a foreign Origin is refused; a cross-site request that
 * stripped `Origin` is refused through `Sec-Fetch-Site`; non-browser clients
 * without either header keep working.
 */
const base: OriginRequestInfo = {
  url: 'https://ppga.example.com/api/self-check/submit',
  host: 'ppga.example.com',
  forwardedHost: 'ppga.example.com',
  forwardedProto: 'https',
  origin: null,
  referer: null,
  secFetchSite: null,
}

const info = (overrides: Partial<OriginRequestInfo>): OriginRequestInfo => ({ ...base, ...overrides })

describe('origin evaluation', () => {
  test('same-origin POST passes (explicit Origin and derived deployment origin)', () => {
    expect(isRequestOriginAllowed(info({ origin: 'https://ppga.example.com' }))).toBe(true)
    expect(isRequestOriginAllowed(info({ origin: 'https://ppga.example.com', secFetchSite: 'same-origin' }))).toBe(true)
  })

  test('a foreign Origin is rejected', () => {
    expect(isRequestOriginAllowed(info({ origin: 'https://evil.example.net' }))).toBe(false)
    expect(isRequestOriginAllowed(info({ origin: 'http://ppga.example.com' }))).toBe(false)
    expect(isRequestOriginAllowed(info({ origin: 'null' }))).toBe(false)
  })

  test('a missing Origin with cross-site/same-site fetch metadata is rejected', () => {
    expect(isRequestOriginAllowed(info({ origin: null, secFetchSite: 'cross-site' }))).toBe(false)
    expect(isRequestOriginAllowed(info({ origin: null, secFetchSite: 'same-site' }))).toBe(false)
  })

  test('non-browser callers without Origin/Referer/Sec-Fetch-Site keep working', () => {
    expect(isRequestOriginAllowed(info({ origin: null }))).toBe(true)
  })

  test('a Referer must be allowed when it is the only origin signal', () => {
    expect(isRequestOriginAllowed(info({ origin: null, referer: 'https://evil.example.net/x' }))).toBe(false)
    expect(isRequestOriginAllowed(info({ origin: null, referer: 'https://ppga.example.com/x' }))).toBe(true)
  })

  test('a foreign Referer is rejected even when Sec-Fetch-Site says same-origin', () => {
    expect(
      isRequestOriginAllowed(
        info({
          origin: null,
          secFetchSite: 'same-origin',
          referer: 'https://evil.example.net/x',
        }),
      ),
    ).toBe(false)
    expect(
      isRequestOriginAllowed(
        info({
          origin: null,
          secFetchSite: 'same-origin',
          referer: 'https://ppga.example.com/x',
        }),
      ),
    ).toBe(true)
    expect(
      isRequestOriginAllowed(info({ origin: null, secFetchSite: 'same-origin', referer: 'not a url' })),
    ).toBe(false)
  })

  test('unknown Sec-Fetch-Site values are rejected unless the header is absent', () => {
    expect(isRequestOriginAllowed(info({ origin: null, secFetchSite: 'unexpected' }))).toBe(false)
    expect(isRequestOriginAllowed(info({ origin: null, secFetchSite: 'none' }))).toBe(true)
    expect(isRequestOriginAllowed(info({ origin: null, secFetchSite: null }))).toBe(true)
  })

  test('a configured allowlist with no valid origins fails closed', () => {
    expect(parseAllowedOrigins(undefined)).toBeNull()
    expect(parseAllowedOrigins('   ')).toBeNull()
    expect(parseAllowedOrigins('not a url, ftp://ppga.example.com')).toEqual([])
    const empty: string[] = []
    expect(isRequestOriginAllowed(info({ origin: 'https://ppga.example.com' }), empty)).toBe(false)
    expect(isRequestOriginAllowed(info({ origin: null }), empty)).toBe(false)
    expect(isExportRequestOriginAllowed(info({ secFetchSite: 'none' }), empty)).toBe(false)
    expect(isExportRequestOriginAllowed(info({}), empty)).toBe(false)
  })

  test('an explicit allowlist replaces the derived origin', () => {
    const allowlist = parseAllowedOrigins('https://ppga.example.com, https://ppga-git-main.vercel.app')
    expect(allowlist).toEqual(['https://ppga.example.com', 'https://ppga-git-main.vercel.app'])
    expect(isRequestOriginAllowed(info({ origin: 'https://ppga-git-main.vercel.app' }), allowlist)).toBe(true)
    expect(isRequestOriginAllowed(info({ origin: 'https://other.vercel.app' }), allowlist)).toBe(false)
  })

  test('Vercel preview hosts are derived from x-forwarded-host (no env pinning)', () => {
    const preview = info({
      url: 'https://internal.local/api/x',
      host: 'internal.local',
      forwardedHost: 'ppga-abc123-aszeroo.vercel.app',
      forwardedProto: 'https',
      origin: 'https://ppga-abc123-aszeroo.vercel.app',
    })
    expect(isRequestOriginAllowed(preview)).toBe(true)
  })

  test('the first hop of a comma-separated forwarded host/proto is used', () => {
    const proxied = info({
      url: 'http://localhost:3000/api/x',
      host: 'localhost:3000',
      forwardedHost: 'ppga.example.com, internal.lb',
      forwardedProto: 'https, http',
      origin: 'https://ppga.example.com',
    })
    expect(isRequestOriginAllowed(proxied)).toBe(true)
  })

  test('normalizeOrigin strips paths/default ports and ignores non-http schemes', () => {
    expect(normalizeOrigin('https://ppga.example.com/')).toBe('https://ppga.example.com')
    expect(normalizeOrigin('https://ppga.example.com:443/x')).toBe('https://ppga.example.com')
    expect(normalizeOrigin('ftp://ppga.example.com')).toBeNull()
    expect(normalizeOrigin('not a url')).toBeNull()
  })
})

describe('export GET same-origin evaluation (SEC-06)', () => {
  test('allows same-origin and top-level navigations plus non-browser clients', () => {
    expect(isExportRequestOriginAllowed(info({ secFetchSite: 'same-origin' }))).toBe(true)
    expect(isExportRequestOriginAllowed(info({ secFetchSite: 'none' }))).toBe(true)
    expect(isExportRequestOriginAllowed(info({}))).toBe(true)
    expect(
      isExportRequestOriginAllowed(
        info({
          secFetchSite: 'same-origin',
          referer: 'https://ppga.example.com/admin/export',
        }),
      ),
    ).toBe(true)
  })

  test('refuses cross-site and same-site fetch metadata, even alongside a same-origin Origin', () => {
    expect(isExportRequestOriginAllowed(info({ secFetchSite: 'cross-site' }))).toBe(false)
    expect(isExportRequestOriginAllowed(info({ secFetchSite: 'same-site' }))).toBe(false)
    expect(
      isExportRequestOriginAllowed(
        info({ secFetchSite: 'cross-site', origin: 'https://ppga.example.com' }),
      ),
    ).toBe(false)
    expect(isExportRequestOriginAllowed(info({ secFetchSite: 'unexpected' }))).toBe(false)
  })

  test('refuses foreign or malformed Origin and Referer', () => {
    expect(isExportRequestOriginAllowed(info({ origin: 'https://evil.example.net' }))).toBe(false)
    expect(isExportRequestOriginAllowed(info({ origin: 'null' }))).toBe(false)
    expect(
      isExportRequestOriginAllowed(info({ referer: 'https://evil.example.net/page' })),
    ).toBe(false)
    expect(isExportRequestOriginAllowed(info({ referer: 'not a url' }))).toBe(false)
    expect(
      isExportRequestOriginAllowed(
        info({
          origin: 'https://ppga.example.com',
          referer: 'https://evil.example.net/page',
        }),
      ),
    ).toBe(false)
  })

  test('an explicit allowlist applies to the export guard too', () => {
    const allowlist = parseAllowedOrigins('https://ppga.example.com')
    expect(
      isExportRequestOriginAllowed(info({ secFetchSite: 'none' }), allowlist),
    ).toBe(true)
    expect(
      isExportRequestOriginAllowed(
        info({ secFetchSite: 'none', origin: 'https://other.vercel.app' }),
        allowlist,
      ),
    ).toBe(false)
  })
})
