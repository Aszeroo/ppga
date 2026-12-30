import { test, expect } from 'vitest'

import {
  normalizeAdminPublicationState,
  resolveAdminCatalogState,
  resolveAdminGameStartRoute,
  resolveAdminPreviewAccess,
} from '../../lib/admin/arcadePreview'

test('admin preview access: only admin passes; missing session goes to login; other roles denied', () => {
  expect(resolveAdminPreviewAccess('ok', 'admin')).toBe('ok')
  expect(resolveAdminPreviewAccess('ok', 'teacher')).toBe('denied')
  expect(resolveAdminPreviewAccess('ok', 'learner')).toBe('denied')
  expect(resolveAdminPreviewAccess('ok', undefined)).toBe('denied')
  expect(resolveAdminPreviewAccess('empty', 'admin')).toBe('denied')
  expect(resolveAdminPreviewAccess('unauthorized', 'admin')).toBe('unauthorized')
  expect(resolveAdminPreviewAccess('error', 'admin')).toBe('gate-error')
  expect(resolveAdminPreviewAccess('not-configured', 'admin')).toBe('gate-error')
})

test('admin catalog state maps ready/empty/error/denied/unauthorized/not-configured', () => {
  expect(resolveAdminCatalogState('ok', [{ game_key: 'g' }])).toBe('ready')
  expect(resolveAdminCatalogState('ok', [])).toBe('empty')
  expect(resolveAdminCatalogState('empty', [])).toBe('empty')
  expect(resolveAdminCatalogState('error', [])).toBe('error')
  expect(resolveAdminCatalogState('denied', [])).toBe('denied')
  expect(resolveAdminCatalogState('unauthorized', [])).toBe('unauthorized')
  expect(resolveAdminCatalogState('not-configured', [])).toBe('not-configured')
  expect(resolveAdminCatalogState('mystery', [])).toBe('error')
})

test('admin game start failure status maps to login/notFound/denied/notConfigured/unavailable', () => {
  expect(resolveAdminGameStartRoute('ok')).toBe('ok')
  expect(resolveAdminGameStartRoute('unauthorized')).toBe('login')
  expect(resolveAdminGameStartRoute('not_found')).toBe('notFound')
  expect(resolveAdminGameStartRoute('invalid_input')).toBe('notFound')
  expect(resolveAdminGameStartRoute('denied')).toBe('denied')
  expect(resolveAdminGameStartRoute('not-configured')).toBe('notConfigured')
  expect(resolveAdminGameStartRoute('error')).toBe('unavailable')
})

test('publication badge state only marks explicit published rows as PUBLISHED', () => {
  expect(normalizeAdminPublicationState('published')).toBe('published')
  expect(normalizeAdminPublicationState('draft')).toBe('draft')
  expect(normalizeAdminPublicationState('archived')).toBe('draft')
  expect(normalizeAdminPublicationState(undefined)).toBe('draft')
})
