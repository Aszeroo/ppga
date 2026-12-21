/**
 * @vit-environment jsdom
 */
import { test, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

import { render, cleanup } from '@testing-library/react'

import { PageSkeleton } from '../../components/Skeleton'
import { readAppCss } from '../helpers/appCss'

const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('PageSkeleton reserves a status region with the route variant marker and blocks', () => {
  const course = render(<PageSkeleton variant="course" label="Loading course" />)
  const status = course.getByRole('status', { name: 'Loading course' })
  expect(status.getAttribute('aria-busy')).toBe('true')
  expect(status.getAttribute('data-ppg-skeleton')).toBe('course')
  expect(status.className).toContain('ppg-page-wrap')
  expect(status.querySelectorAll('.ppg-skeleton-card')).toHaveLength(9)
  expect(status.querySelector('.ppg-skeleton-title')).toBeTruthy()
  expect(status.querySelector('.ppg-skeleton-grid')?.getAttribute('aria-hidden')).toBe('true')
  cleanup()

  const lesson = render(<PageSkeleton variant="lesson" label="Loading lesson" />)
  expect(lesson.container.querySelector('[data-ppg-skeleton="lesson"]')).toBeTruthy()
  expect(lesson.container.querySelector('.ppg-skeleton-index')).toBeTruthy()
  expect(lesson.container.querySelector('.ppg-skeleton-reader')).toBeTruthy()
  expect(lesson.container.querySelectorAll('.ppg-skeleton-card')).toHaveLength(0)
  cleanup()

  const moduleSkeleton = render(<PageSkeleton variant="module" />)
  const region = moduleSkeleton.container.querySelector('[data-ppg-skeleton="module"]')!
  expect(region.getAttribute('role')).toBeNull()
  expect(region.querySelectorAll('.ppg-skeleton-card')).toHaveLength(8)
  cleanup()

  const panel = render(<PageSkeleton variant="panel" label="Loading snapshot" />)
  const panelStatus = panel.getByRole('status', { name: 'Loading snapshot' })
  expect(panelStatus.getAttribute('data-ppg-skeleton')).toBe('panel')
  expect(panelStatus.className).toContain('ppg-panel')
  expect(panelStatus.className).not.toContain('ppg-page-wrap')
  expect(panelStatus.getAttribute('aria-busy')).toBe('true')
  expect(panelStatus.querySelectorAll('.ppg-skeleton-card')).toHaveLength(5)
  cleanup()
})

test('loading.tsx boundaries exist for the locale and the course route hierarchy', () => {
  const cases: Array<[string, string]> = [
    ['app/[locale]/loading.tsx', 'variant="page"'],
    ['app/[locale]/course/loading.tsx', 'variant="course"'],
    ['app/[locale]/course/[moduleKey]/loading.tsx', 'variant="module"'],
    ['app/[locale]/course/[moduleKey]/[lessonKey]/loading.tsx', 'variant="lesson"'],
  ]
  for (const [file, marker] of cases) {
    expect(existsSync(`${base}/${file}`), file).toBe(true)
    const src = read(file)
    expect(src).toContain('PageSkeleton')
    expect(src).toContain(marker)
    expect(src).toContain('getTranslations')
    expect(src).toContain('fallbackSuspense')
  }
  // The course/module/lesson Suspense fallbacks are skeletons, not one-line text.
  for (const file of [
    'app/[locale]/course/page.tsx',
    'app/[locale]/course/[moduleKey]/page.tsx',
    'app/[locale]/course/[moduleKey]/[lessonKey]/page.tsx',
  ]) {
    const src = read(file)
    expect(src).toContain('<PageSkeleton')
    expect(src).not.toMatch(/fallback=\{<p>\{t\('fallbackSuspense'\)\}<\/p>\}/)
  }
  // The dashboard's outer + teacher-snapshot Suspense fallbacks are skeletons too.
  const home = read('app/[locale]/page.tsx')
  expect(home).toContain("<PageSkeleton variant=\"page\" label={t('fallbackSuspense')} />")
  expect(home).toContain("<PageSkeleton variant=\"panel\" label={tHome('fallbackSuspense')} />")
  expect(home).not.toContain("<div>{t('fallbackSuspense')}</div>")
  expect(home).not.toContain("<p className=\"ppg-state-line\">{tHome('fallbackSuspense')}</p>")
})

test('CSS reserves main/footer space and defines the skeleton blocks without fixing the footer', () => {
  const css = readAppCss()
  expect(css).toMatch(/\.ppg-app-body > #ppg-main \{[^}]*min-height: calc\(100dvh - 32px\)/)
  expect(css).toMatch(/\.ppg-shell-footer \{[^}]*min-height: 92px/)
  for (const cls of [
    '.ppg-skeleton',
    '.ppg-skeleton-grid',
    '.ppg-skeleton-card',
    '.ppg-skeleton-course-grid',
    '.ppg-skeleton-lesson-grid',
    '.ppg-skeleton-reader',
    '.ppg-skeleton-course-grid .ppg-skeleton-card-tall',
  ]) {
    expect(css).toContain(cls)
  }
  // Footer stays in normal flow (not fixed/sticky).
  const footerRule = css.match(/\.ppg-shell-footer \{[^}]*\}/g)?.join('\n') ?? ''
  expect(footerRule).not.toMatch(/position:\s*(fixed|sticky)/)
})
