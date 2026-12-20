import { test, expect } from 'vitest'

import { jwtSubjectFromAccessToken, looksLikeJwt } from '../../lib/sessionIdentity'

const tokenWith = (claims: Record<string, unknown>) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`

test('jwtSubjectFromAccessToken returns a uuid sub from a JWT-shaped token only', () => {
  expect(jwtSubjectFromAccessToken(tokenWith({ sub: '64110001-0001-0001-0001-000100010001' }))).toBe(
    '64110001-0001-0001-0001-000100010001',
  )
  expect(jwtSubjectFromAccessToken('raw-token')).toBeNull()
  expect(jwtSubjectFromAccessToken(tokenWith({ sub: 'not-a-uuid' }))).toBeNull()
  expect(jwtSubjectFromAccessToken(tokenWith({ role: 'admin' }))).toBeNull()
  expect(looksLikeJwt(tokenWith({ sub: 'x' }))).toBe(true)
  expect(looksLikeJwt('')).toBe(false)
})
