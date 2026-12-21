import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('server-only', () => ({}))

import { NextRequest, NextResponse } from 'next/server'

import middleware from '../../middleware'
import {
  applySecurityHeaders,
  buildContentSecurityPolicy,
  securityHeaders,
} from '../../lib/securityHeaders'

const realFetch = globalThis.fetch
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
  process.env.NEXT_PUBLIC_SUP_ANON_KEY = 'anon-key'
})

afterEach(() => {
  vi.unstubAllGlobals()
  globalThis.fetch = realFetch
})

function sessionToken(role = 'learner'): string {
  const payload = Buffer.from(
    JSON.stringify({ role, exp: 4102444800, iat: 4102444700 }),
  ).toString('base64url')
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`
}

function makeRequest(pathname: string, cookies: Record<string, string> = {}): NextRequest {
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
  return new NextRequest(`http://127.0.0.1:3000${pathname}`, {
    headers: cookie ? { cookie } : {},
  })
}

test('SEC-06: the shared header set carries CSP, nosniff, frame denial, referrer and permissions policy', () => {
  const headers = securityHeaders({})
  expect(headers['Content-Security-Policy']).toContain("default-src 'self'")
  expect(headers['Content-Security-Policy']).toContain("script-src 'self' 'unsafe-inline'")
  expect(headers['Content-Security-Policy']).toContain("style-src 'self' 'unsafe-inline'")
  expect(headers['Content-Security-Policy']).toContain(
    "img-src 'self' data: blob: https://*.supabase.co",
  )
  expect(headers['Content-Security-Policy']).toContain("connect-src 'self'")
  expect(headers['Content-Security-Policy']).toContain("font-src 'self'")
  expect(headers['Content-Security-Policy']).toContain("object-src 'none'")
  expect(headers['Content-Security-Policy']).toContain("base-uri 'self'")
  expect(headers['Content-Security-Policy']).toContain("form-action 'self'")
  expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'")
  expect(headers['X-Content-Type-Options']).toBe('nosniff')
  expect(headers['X-Frame-Options']).toBe('DENY')
  expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
  expect(headers['Permissions-Policy']).toContain('camera=()')
  expect(headers['Permissions-Policy']).toContain('microphone=()')
})

test('SEC-06: the Supabase origin is derived from NEXT_PUBLIC_SUP_URL when set', () => {
  const csp = buildContentSecurityPolicy({
    NEXT_PUBLIC_SUP_URL: 'https://custom-sp.example.com/rest',
  })
  expect(csp).toContain('https://custom-sp.example.com')
  expect(csp).toContain('https://*.supabase.co')
  // Invalid env never breaks the header.
  expect(buildContentSecurityPolicy({ NEXT_PUBLIC_SUP_URL: 'not a url' })).toContain(
    "img-src 'self' data: blob: https://*.supabase.co",
  )
})

test('SEC-06: development CSP allows eval/HMR sockets while production stays strict', () => {
  const dev = buildContentSecurityPolicy({ NODE_ENV: 'development' })
  expect(dev).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'")
  expect(dev).toContain("connect-src 'self' ws: wss:")
  expect(dev).toContain("object-src 'none'")

  const prod = buildContentSecurityPolicy({ NODE_ENV: 'production' })
  expect(prod).toContain("script-src 'self' 'unsafe-inline'")
  expect(prod).not.toContain("'unsafe-eval'")
  expect(prod).toContain("connect-src 'self'")
  expect(prod).not.toContain('ws:')
})

test('SEC-06: applySecurityHeaders mutates a response with every header', () => {
  const res = NextResponse.json({ ok: true })
  applySecurityHeaders(res, {})
  expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  expect(res.headers.get('x-frame-options')).toBe('DENY')
  expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
  expect(res.headers.get('permissions-policy')).toBeTruthy()
})

test('SEC-06: next.config disables x-powered-by, lets middleware own trailing-slash 308s, and applies the catch-all headers', () => {
  const config = read('next.config.ts')
  expect(config).toContain('poweredByHeader: false')
  expect(config).toContain('skipTrailingSlashRedirect: true')
  expect(config).toContain('async headers()')
  expect(config).toContain("source: '/(.*)'")
  expect(config).toContain('securityHeaders(process.env)')
})

test('SEC-06: middleware wraps every response with security headers', async () => {
  const source = read('middleware.ts')
  expect(source).toContain('applySecurityHeaders(await handleRequest(req))')

  // Anonymous root redirect carries the security headers and private no-store.
  const redirect = await middleware(makeRequest('/'))
  expect(redirect.status).toBe(307)
  expect(redirect.headers.get('content-security-policy')).toContain("default-src 'self'")
  expect(redirect.headers.get('x-content-type-options')).toBe('nosniff')
  expect(redirect.headers.get('x-frame-options')).toBe('DENY')
  expect(redirect.headers.get('cache-control')).toBe('private, no-store')

  // Legacy-locale and protected-route redirects also carry private no-store.
  for (const pathname of ['/th/login', '/profile']) {
    const res = await middleware(makeRequest(pathname))
    expect(res.status).toBe(307)
    expect(res.headers.get('cache-control'), pathname).toBe('private, no-store')
  }

  // Revoked-session API 401 carries the headers and private no-store.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          active: false,
          role: 'none',
          must_change_password: false,
          consent: false,
          override: false,
          submitted: false,
        }),
        { status: 200 },
      ),
    ),
  )
  const apiRes = await middleware(
    makeRequest('/api/submissions', { ppga_session: sessionToken() }),
  )
  expect(apiRes.status).toBe(401)
  expect(apiRes.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
  expect(apiRes.headers.get('x-content-type-options')).toBe('nosniff')
  expect(apiRes.headers.get('cache-control')).toBe('private, no-store')
  await expect(apiRes.json()).resolves.toMatchObject({ ok: false, detail: 'session_revoked' })
})
