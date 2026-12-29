import { test, expect } from 'vitest'

import {
  adminPathRequirement,
  canAccessAdminPath,
  normalizeAdminPath,
  roleSatisfiesAdminRequirement,
} from '../../lib/adminAccess'

/**
 * Phase 0 task 9 (ADMIN-01) / decision D4: the pure admin-area access table.
 * Admin-only paths match the admin-only RPCs (`ppg_admin_users_list`,
 * `ppg_admin_audit_list`, `ppg_change_role`, `ppg_set_consent`,
 * `ppg_prettest_unlock_override`, `ppg_set_publication`); export and
 * provisioning allow teachers too, matching the existing
 * `ppg_research_export` and `ppg_provision_finalize` gates.
 */
test('admin-only paths: users, audit, publication (and fail-closed default)', () => {
  expect(adminPathRequirement('/admin/users')).toBe('admin')
  expect(adminPathRequirement('/admin/audit')).toBe('admin')
  expect(adminPathRequirement('/admin/publication')).toBe('admin')
  expect(adminPathRequirement('/admin/arcade')).toBe('admin')
  expect(adminPathRequirement('/admin/arcade/chapter-04-text-doctor')).toBe('admin')
  expect(adminPathRequirement('/admin/arcade/')).toBe('admin')
  expect(adminPathRequirement('/th/admin/arcade')).toBe('admin')
  expect(adminPathRequirement('/admin')).toBe('admin')
  expect(adminPathRequirement('/admin/unknown')).toBe('admin')
  expect(adminPathRequirement('')).toBe('admin')
  expect(adminPathRequirement(null)).toBe('admin')
})

test('staff paths: export and provisioning allow admin + teacher', () => {
  expect(adminPathRequirement('/admin/export')).toBe('staff')
  expect(adminPathRequirement('/admin/provisioning')).toBe('staff')
  expect(adminPathRequirement('/th/admin/export')).toBe('staff')
  expect(adminPathRequirement('/th/admin/provisioning/')).toBe('staff')
})

test('path normalization strips query/fragment, locale prefix and non-canonical forms', () => {
  expect(normalizeAdminPath('/admin/users?x=1#y')).toBe('/admin/users')
  expect(normalizeAdminPath('/th/admin/audit')).toBe('/admin/audit')
  expect(normalizeAdminPath('/en/admin/users/')).toBe('/admin/users')
  expect(normalizeAdminPath('/Admin/Export//')).toBe('/admin/export')
  expect(normalizeAdminPath('admin/users')).toBe('/admin/users')
  expect(normalizeAdminPath('/th')).toBe('/')
  expect(normalizeAdminPath('/th/admin/users')).toBe('/admin/users')
})

test('roles: admin passes both requirements; teacher and learner pass per requirement', () => {
  expect(roleSatisfiesAdminRequirement('admin', 'admin')).toBe(true)
  expect(roleSatisfiesAdminRequirement('admin', 'staff')).toBe(true)
  expect(roleSatisfiesAdminRequirement('teacher', 'admin')).toBe(false)
  expect(roleSatisfiesAdminRequirement('teacher', 'staff')).toBe(true)
  expect(roleSatisfiesAdminRequirement('learner', 'admin')).toBe(false)
  expect(roleSatisfiesAdminRequirement('learner', 'staff')).toBe(false)
  expect(roleSatisfiesAdminRequirement(undefined, 'admin')).toBe(false)
  expect(roleSatisfiesAdminRequirement(undefined, 'staff')).toBe(false)
  expect(roleSatisfiesAdminRequirement(null, 'staff')).toBe(false)
  expect(roleSatisfiesAdminRequirement('', 'staff')).toBe(false)
})

test('canAccessAdminPath: the page gate decision matrix', () => {
  expect(canAccessAdminPath('admin', '/admin/users')).toBe(true)
  expect(canAccessAdminPath('admin', '/admin/audit')).toBe(true)
  expect(canAccessAdminPath('admin', '/admin/publication')).toBe(true)
  expect(canAccessAdminPath('admin', '/admin/export')).toBe(true)
  expect(canAccessAdminPath('admin', '/admin/provisioning')).toBe(true)
  expect(canAccessAdminPath('admin', '/admin/arcade')).toBe(true)
  expect(canAccessAdminPath('admin', '/admin/arcade/chapter-04-text-doctor')).toBe(true)

  expect(canAccessAdminPath('teacher', '/admin/arcade')).toBe(false)
  expect(canAccessAdminPath('teacher', '/admin/arcade/chapter-04-text-doctor')).toBe(false)
  expect(canAccessAdminPath('teacher', '/admin/users')).toBe(false)
  expect(canAccessAdminPath('teacher', '/admin/audit')).toBe(false)
  expect(canAccessAdminPath('teacher', '/admin/publication')).toBe(false)
  expect(canAccessAdminPath('teacher', '/admin/export')).toBe(true)
  expect(canAccessAdminPath('teacher', '/admin/provisioning')).toBe(true)
  expect(canAccessAdminPath('teacher', '/th/admin/export')).toBe(true)

  for (const path of ['/admin/users', '/admin/audit', '/admin/publication', '/admin/export', '/admin/provisioning', '/admin/arcade', '/admin/arcade/chapter-04-text-doctor']) {
    expect(canAccessAdminPath('learner', path)).toBe(false)
    expect(canAccessAdminPath(undefined, path)).toBe(false)
  }
})
