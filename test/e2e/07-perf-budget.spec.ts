import { test, expect, type Page } from '@playwright/test'

import {
  accounts,
  LEARNER_UUID,
  closeLearnerGateForE2E,
  hasThai,
  openLearnerGateForE2E,
  signIn,
} from './helpers'

/**
 * Phase 2 TEST-01 / PERF-01 budgets:
 * - login and authenticated course HTML document sizes stay under generous
 *   budgets (measured locally 2026-12-21: login ~76 KB, course ~154 KB);
 * - /course schedules at most 2 background prefetch/RSC requests (prefetch is
 *   opted out app-wide, current behavior is 0);
 * - the public static assets answer 200 with Thai-only/prefixless content;
 * - key pages load without CSP or uncaught console errors.
 */
const LOGIN_HTML_BUDGET_BYTES = 160_000
const COURSE_HTML_BUDGET_BYTES = 320_000
const MAX_BACKGROUND_PREFETCH_REQUESTS = 2

const BASE_URL = process.env.PPG_E2E_BASE_URL ?? 'http://127.0.0.1:3000'

async function waitForMainContent(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const main = document.querySelector('main')
      return Boolean(main && (main.innerText ?? '').trim().length > 20)
    },
    undefined,
    { timeout: 20000 },
  )
  await page.waitForTimeout(150)
}

test.describe('TEST-01 performance budgets + CSP errors', () => {
  test.setTimeout(240000)
  let gateSince = ''

  test.beforeAll(async ({ browser }) => {
    gateSince = await openLearnerGateForE2E(browser, LEARNER_UUID.two)
  })

  test.afterAll(() => {
    if (gateSince) closeLearnerGateForE2E(LEARNER_UUID.two, gateSince)
  })

  test('login and authenticated /course HTML document sizes stay within budget', async ({ page }, testInfo) => {
    const loginResponse = await page.goto('/login')
    expect(loginResponse?.status()).toBe(200)
    const loginBytes = (await loginResponse!.body()).length
    expect(
      loginBytes,
      `/login HTML ${loginBytes} bytes exceeds budget ${LOGIN_HTML_BUDGET_BYTES}`,
    ).toBeLessThanOrEqual(LOGIN_HTML_BUDGET_BYTES)

    await signIn(page, 'th', accounts.learners.two, '')
    const courseResponse = await page.goto('/course')
    expect(courseResponse?.status()).toBe(200)
    expect(new URL(page.url()).pathname).toBe('/course')
    const courseBytes = (await courseResponse!.body()).length
    testInfo.annotations.push({
      type: 'html-bytes',
      description: `login=${loginBytes} course=${courseBytes}`,
    })
    expect(
      courseBytes,
      `/course HTML ${courseBytes} bytes exceeds budget ${COURSE_HTML_BUDGET_BYTES}`,
    ).toBeLessThanOrEqual(COURSE_HTML_BUDGET_BYTES)
  })

  test('/course makes at most 2 background prefetch/RSC requests', async ({ page }) => {
    await signIn(page, 'th', accounts.learners.two, '')
    const origin = new URL(page.url()).origin
    const background: string[] = []

    page.on('request', (request) => {
      if (request.method() !== 'GET') return
      const url = new URL(request.url())
      if (url.origin !== origin) return
      const headers = request.headers()
      const prefetchHeader =
        headers['next-router-prefetch'] !== undefined ||
        headers['next-router-segment-prefetch'] !== undefined
      if (prefetchHeader || headers['rsc'] === '1' || url.searchParams.has('_rsc')) {
        background.push(request.url())
      }
    })

    await page.goto('/course')
    await waitForMainContent(page)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1000)

    expect(
      background.length,
      `background prefetch/RSC requests (${background.join(', ')}) exceed ${MAX_BACKGROUND_PREFETCH_REQUESTS}`,
    ).toBeLessThanOrEqual(MAX_BACKGROUND_PREFETCH_REQUESTS)
  })

  test('key pages load with no CSP or uncaught console errors', async ({ browser }) => {
    const errors: string[] = []
    const watch = (page: Page) => {
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`${page.url()}: ${message.text()}`)
      })
      page.on('pageerror', (error) => {
        errors.push(`${page.url()}: pageerror ${error.message}`)
      })
    }

    const learnerContext = await browser.newContext()
    const learner = await learnerContext.newPage()
    watch(learner)
    await learner.goto('/login')
    await learner.waitForLoadState('networkidle')
    await signIn(learner, 'th', accounts.learners.two, '')
    for (const path of ['/', '/course', '/profile', '/change-password']) {
      await learner.goto(path)
      await waitForMainContent(learner)
    }
    await learner.waitForLoadState('networkidle')
    await learnerContext.close()

    const adminContext = await browser.newContext()
    const admin = await adminContext.newPage()
    watch(admin)
    await signIn(admin, 'th', accounts.admin, '')
    for (const path of ['/admin/users', '/admin/export']) {
      await admin.goto(path)
      await waitForMainContent(admin)
    }
    await admin.waitForLoadState('networkidle')
    await adminContext.close()

    const teacherContext = await browser.newContext()
    const teacher = await teacherContext.newPage()
    watch(teacher)
    await signIn(teacher, 'th', accounts.teacher, '')
    for (const path of ['/teacher/attendance', '/teacher/progress']) {
      await teacher.goto(path)
      await waitForMainContent(teacher)
    }
    await teacher.waitForLoadState('networkidle')
    await teacherContext.close()

    expect(errors).toEqual([])
  })
})

test.describe('TEST-01 public static assets', () => {
  test('icon/robots/sitemap/manifest answer 200 with Thai-only prefixless content', async ({ request }) => {
    const icon = await request.get(`${BASE_URL}/icon.svg`)
    expect(icon.status()).toBe(200)
    expect(icon.headers()['content-type']).toContain('image/svg+xml')
    const iconText = await icon.text()
    expect(iconText.trimStart().startsWith('<svg')).toBe(true)
    expect(iconText).not.toMatch(/(?:href|src)=/)
    expect(iconText).not.toContain('/th/')
    expect(iconText).not.toContain('/en/')

    const robots = await request.get(`${BASE_URL}/robots.txt`)
    expect(robots.status()).toBe(200)
    expect(robots.headers()['content-type']).toContain('text/plain')
    const robotsText = await robots.text()
    expect(robotsText).toContain('Allow: /login')
    expect(robotsText).toContain('Sitemap: https://ppga.vercel.app/sitemap.xml')
    expect(robotsText).not.toMatch(/(?:^|[\s:])\/(?:th|en)(?=\/|\s|$)/m)
    expect(robotsText).not.toContain('/th/')
    expect(robotsText).not.toContain('/en/')

    const sitemap = await request.get(`${BASE_URL}/sitemap.xml`)
    expect(sitemap.status()).toBe(200)
    expect(sitemap.headers()['content-type']).toContain('xml')
    const sitemapText = await sitemap.text()
    expect(sitemapText).toContain('<loc>https://ppga.vercel.app/login</loc>')
    expect(sitemapText.match(/<loc>/g) ?? []).toHaveLength(1)
    expect(sitemapText).not.toContain('/th/')
    expect(sitemapText).not.toContain('/en/')

    const manifestResponse = await request.get(`${BASE_URL}/manifest.webmanifest`)
    expect(manifestResponse.status()).toBe(200)
    expect(manifestResponse.headers()['content-type']).toContain('manifest')
    const manifest = JSON.parse(await manifestResponse.text()) as {
      name: string
      description: string
      lang: string
      start_url: string
      scope: string
      icons: { src: string }[]
    }
    expect(manifest.lang).toBe('th')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(hasThai(manifest.name)).toBe(true)
    expect(hasThai(manifest.description)).toBe(true)
    expect(manifest.icons.length).toBeGreaterThan(0)
    for (const iconEntry of manifest.icons) {
      expect(iconEntry.src.startsWith('/')).toBe(true)
      expect(iconEntry.src).not.toMatch(/^\/(?:th|en)(?:\/|$)/)
    }
  })
})
