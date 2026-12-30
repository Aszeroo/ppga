import { test, expect } from 'vitest'

import {
  canonicalPath,
  isProtectedPath,
  isPublicAssetPath,
  legacyLocaleRedirect,
  sameCanonicalPath,
} from '../../lib/routePath'

test('canonicalPath lowercases, collapses slashes and drops trailing slash', () => {
  expect(canonicalPath('/Admin/users')).toBe('/admin/users')
  expect(canonicalPath('//admin//users/')).toBe('/admin/users')
  expect(canonicalPath('/Course/')).toBe('/course')
  expect(canonicalPath('/')).toBe('/')
  expect(canonicalPath('///')).toBe('/')
})

test('legacyLocaleRedirect maps /th and /en prefixes to the prefixless path', () => {
  expect(legacyLocaleRedirect('/th/login')).toBe('/login')
  expect(legacyLocaleRedirect('/TH/Login/')).toBe('/login')
  expect(legacyLocaleRedirect('/en')).toBe('/')
  expect(legacyLocaleRedirect('/th')).toBe('/')
  expect(legacyLocaleRedirect('/en/course/chapter-01')).toBe('/course/chapter-01')
  expect(legacyLocaleRedirect('/course')).toBeNull()
  expect(legacyLocaleRedirect('/thai')).toBeNull()
})

test('isProtectedPath catches case, slash and sub-path variants', () => {
  const routes = ['/admin/users', '/course', '/teacher/progress', '/arcade']
  expect(isProtectedPath('/admin/users', routes)).toBe(true)
  expect(isProtectedPath('/Admin/Users/', routes)).toBe(true)
  expect(isProtectedPath('//course/chapter-01', routes)).toBe(true)
  expect(isProtectedPath('/teacher/progress/student-1', routes)).toBe(true)
  expect(isProtectedPath('/courseware', routes)).toBe(false)
  expect(isProtectedPath('/arcade', routes)).toBe(true)
  expect(isProtectedPath('/Arcade/', routes)).toBe(true)
  expect(isProtectedPath('/x.y/admin/users', routes)).toBe(false)
  expect(sameCanonicalPath('/Admin/users/', '/admin/users')).toBe(true)
})

test('isPublicAssetPath only passes real root assets', () => {
  expect(isPublicAssetPath('/favicon.ico')).toBe(true)
  expect(isPublicAssetPath('/robots.txt')).toBe(true)
  expect(isPublicAssetPath('/sitemap.xml')).toBe(true)
  expect(isPublicAssetPath('/manifest.webmanifest')).toBe(true)
  expect(isPublicAssetPath('/Icon.svg')).toBe(true)
  expect(isPublicAssetPath('/assets/v3-icons/check.png')).toBe(true)
  expect(isPublicAssetPath('/x.y/admin/users')).toBe(false)
  expect(isPublicAssetPath('/foo.txt')).toBe(false)
})
