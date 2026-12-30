import { test, expect, type Page } from '@playwright/test'

import {
  accounts,
  LEARNER_UUID,
  closeLearnerGateForE2E,
  expectCleanCopy,
  hasThai,
  openLearnerGateForE2E,
  signIn,
  t,
} from './helpers'
import { decodeNextFlightScripts, extractJsonArrayAfterKey } from '../helpers/nextFlight'

/**
 * Phase 2 TEST-01 route crawl + regression gates (Thai-only prefixless app):
 * anonymous redirects + Thai 404, authenticated learner/teacher/admin key
 * routes (titles/metadata/clean copy), role doors, and the soft-navigation
 * i18n regression (the persistent layout's message provider).
 */
const PROTECTED_ROUTES = [
  '/profile',
  '/change-password',
  '/logout',
  '/health',
  '/admin/users',
  '/admin/audit',
  '/admin/provisioning',
  '/pre-test',
  '/post-test',
  '/survey',
  '/course',
  '/arcade',
  '/admin/publication',
  '/admin/export',
  '/admin/arcade',
  '/content',
  '/teacher/progress',
  '/teacher/students',
  '/teacher/attendance',
  '/teacher/review',
]

const TITLE_TEMPLATE = t(['metadata', 'titleTemplate'])

function expectedTitle(titleKey: string): string {
  return TITLE_TEMPLATE.replace('%s', t(['metadata', 'pages', titleKey, 'title']))
}

function expectedDescription(titleKey: string): string {
  return t(['metadata', 'pages', titleKey, 'description'])
}

async function expectThaiOnlyChrome(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('lang', 'th')
  await expect(page.locator('#ppga-locale-selector')).toHaveCount(0)
  await expect(page.locator('a[href^="/th/"], a[href^="/en/"]')).toHaveCount(0)
}

async function waitForMainContent(page: Page): Promise<string> {
  await page.waitForFunction(
    () => {
      const main = document.querySelector('main')
      return Boolean(main && (main.innerText ?? '').trim().length > 20)
    },
    undefined,
    { timeout: 20000 },
  )
  await page.waitForTimeout(150)
  return page.locator('body').innerText()
}

interface CrawlRoute {
  path: string
  titleKey: string
  snippet?: string[]
  allowRetiredTerms?: boolean
}

/** Decode the Next.js RSC flight stream from the page's inline push chunks.
 * Chunk types 0 (bootstrap) and 2 (form state) carry no data; type 1 is a
 * UTF-8 string and type 3 is base64 binary decoded through TextDecoder. The
 * decoder throws on malformed scripts or unknown chunk types so a protocol
 * change fails loudly instead of weakening the leak assertions below. */
async function readNextFlight(page: Page): Promise<string> {
  const scripts = await page.evaluate(() =>
    Array.from(document.scripts)
      .map((script) => script.textContent ?? '')
      .filter((text) => text.includes('self.__next_f.push(')),
  )
  return decodeNextFlightScripts(scripts)
}

async function expectCrawlPage(page: Page, route: CrawlRoute): Promise<void> {
  const response = await page.goto(route.path)
  expect(response, `no response for ${route.path}`).toBeTruthy()
  expect(response!.status(), `${route.path} status`).toBe(200)
  expect(new URL(page.url()).pathname, `${route.path} landed URL`).toBe(route.path)
  await expect(page.locator('[data-ppg-not-found="true"]')).toHaveCount(0)
  await expectThaiOnlyChrome(page)

  const title = expectedTitle(route.titleKey)
  const description = expectedDescription(route.titleKey)
  expect(hasThai(title), `${route.path} title has Thai`).toBe(true)
  expect(hasThai(description), `${route.path} description has Thai`).toBe(true)
  await expect(page).toHaveTitle(title)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', description)

  const bodyText = await waitForMainContent(page)
  const mainText = await page.locator('main').first().innerText()
  if (route.snippet) {
    await expect(mainText, `${route.path} content`).toContain(t(route.snippet))
  }
  expectCleanCopy(bodyText, route.path, { allowRetiredTerms: route.allowRetiredTerms })
  expectCleanCopy(mainText, `${route.path} main`, { allowRetiredTerms: route.allowRetiredTerms })
}

test.describe('TEST-01 anonymous route crawl', () => {
  test.setTimeout(180000)

  test('protected routes redirect to /login; legacy prefixes redirect; unknown paths are Thai 404', async ({ page }) => {
    for (const path of ['/', ...PROTECTED_ROUTES]) {
      await page.goto(path)
      await expect(page, `${path} redirects to login`).toHaveURL(/\/login$/)
      await expectThaiOnlyChrome(page)
    }
    expectCleanCopy(await page.locator('body').innerText(), '/login')

    for (const legacy of ['/th/login', '/en/login']) {
      const raw = await page.request.get(legacy, { maxRedirects: 0 })
      expect(raw.status(), `${legacy} redirect status`).toBe(307)
      expect(raw.headers().location, `${legacy} Location`).toContain('/login')
      await page.goto(legacy)
      await expect(page, `${legacy} lands on /login`).toHaveURL(/\/login$/)
      await expectThaiOnlyChrome(page)
    }

    for (const bad of ['/foo.txt', '/definitely-not-a-route-xyz']) {
      const response = await page.goto(bad)
      expect(response?.status(), `${bad} status`).toBe(404)
      expect(new URL(page.url()).pathname, `${bad} keeps pathname`).toBe(bad)
      await expect(page.locator('[data-ppg-not-found="true"]')).toBeVisible()
      await expect(page.locator('h1').first()).toContainText(t(['notFound', 'title']))
      await expect(page.locator('body')).toContainText(t(['notFound', 'body']))
      await expectThaiOnlyChrome(page)
      expectCleanCopy(await page.locator('body').innerText(), bad)
    }
  })
})

test.describe('TEST-01 learner crawl + role doors + soft navigation', () => {
  test.setTimeout(240000)
  let gateSince = ''

  test.beforeAll(async ({ browser }) => {
    gateSince = await openLearnerGateForE2E(browser, LEARNER_UUID.two)
  })

  test.afterAll(() => {
    if (gateSince) closeLearnerGateForE2E(LEARNER_UUID.two, gateSince)
  })

  test('learner key routes: Thai titles/metadata (chapter vs lesson distinct), clean copy', async ({ page }) => {
    await signIn(page, 'th', accounts.learners.two, '')

    const routes: CrawlRoute[] = [
      { path: '/', titleKey: 'home', snippet: ['home', 'nextAction'] },
      {
        path: '/arcade',
        titleKey: 'arcade',
        snippet: ['games', 'arcadeTitle'],
      },
      { path: '/course', titleKey: 'course', snippet: ['course', 'title'] },
      { path: '/course/chapter-01', titleKey: 'chapter', snippet: ['lesson', 'list'] },
      {
        path: '/course/chapter-01/chapter-01-lesson-01',
        titleKey: 'lesson',
        snippet: ['lesson', 'linkMap'],
      },
      {
        path: '/course/chapter-04/game',
        titleKey: 'game',
        snippet: ['games', 'title'],
      },
      {
        path: '/course/chapter-01/chapter-test/pre',
        titleKey: 'chapterTestPre',
        snippet: ['chapterTest', 'preTitle'],
      },
      {
        path: '/course/chapter-01/mission',
        titleKey: 'mission',
        snippet: ['mission', 'passState'],
      },
      { path: '/badges', titleKey: 'badges', snippet: ['badge', 'title'] },
      { path: '/leaderboard', titleKey: 'leaderboard', snippet: ['leaderboard', 'tableLabel'] },
      { path: '/profile', titleKey: 'profile', snippet: ['profile', 'enrolled'] },
      {
        path: '/change-password',
        titleKey: 'changePassword',
        snippet: ['changePassword', 'intro'],
      },
      { path: '/content', titleKey: 'content', snippet: ['content', 'gateLabel'] },
      { path: '/pre-test', titleKey: 'preTest', snippet: ['pretest', 'instrumentHeading'] },
      { path: '/post-test', titleKey: 'postTest', snippet: ['posttest', 'instrumentHeading'] },
      { path: '/survey', titleKey: 'survey', snippet: ['survey', 'instrumentHeading'] },
      { path: '/health', titleKey: 'health', snippet: ['health', 'systemTitle'] },
    ]
    for (const route of routes) await expectCrawlPage(page, route)

    // Gated learner lobby: the hero plus one full cabinet per published game,
    // each linking into its chapter game route, with clean Thai copy.
    await page.goto('/arcade')
    await expect(page.locator('[data-ppg-arcade="lobby"]')).toBeVisible()
    await expect(page.locator('[data-ppg-arcade-hero="true"]')).toBeVisible()
    await expect(page.locator('[data-ppg-arcade-practice-note="true"]')).toBeVisible()
    await expect(page.locator('[data-ppg-cabinet]')).toHaveCount(9)
    await expect(page.locator('[data-ppg-game-link]')).toHaveCount(9)
    await expect(page.locator('[data-ppg-arcade-summary="total"]')).toContainText('9')
    await expect(page.locator('[data-ppg-arcade-summary="stars"]')).toContainText('27')
    const cabinetLinks = await page.locator('[data-ppg-game-link]').evaluateAll((links) =>
      links.map((link) => link.getAttribute('data-ppg-game-link')),
    )
    expect(cabinetLinks).toEqual([
      'chapter-01-slide-storyline',
      'chapter-02-storyboard-builder',
      'chapter-03-ribbon-rush',
      'chapter-04-text-doctor',
      'chapter-05-object-fixer',
      'chapter-06-chart-match',
      'chapter-07-diagram-detective',
      'chapter-08-timing-director',
      'chapter-09-presentation-day',
    ])
    expectCleanCopy(await page.locator('main').first().innerText(), '/arcade cabinets')

    // The arcade start payload never ships answer keys or explanations to
    // the browser: the intro page HTML/flight data stays client-safe. Check
    // the unquoted key names (so escaped JSON keys cannot slip through) and
    // decode the RSC flight to assert the exact interactive template payload
    // shapes for all nine chapter games.
    const forbiddenKeys = [
      'check_answer_key',
      'explanation_th',
      'correct_answer',
      'answer_key',
      'is_correct',
    ]
    const gameRoutes = [
      { path: '/course/chapter-01/game', template: 'story_order' },
      { path: '/course/chapter-02/game', template: 'story_order' },
      { path: '/course/chapter-03/game', template: 'hotspot' },
      { path: '/course/chapter-04/game', template: 'slide_clinic' },
      { path: '/course/chapter-05/game', template: 'slide_clinic' },
      { path: '/course/chapter-06/game', template: 'chart_lab' },
      { path: '/course/chapter-07/game', template: 'hotspot' },
      { path: '/course/chapter-08/game', template: 'stage_cue' },
      { path: '/course/chapter-09/game', template: 'hotspot' },
    ] as const
    const hotspotSurfaces = ['ribbon', 'smartart', 'table', 'delivery']
    const stageEffects = ['fade', 'slide', 'zoom', 'pop', 'pulse', 'exit']
    for (const route of gameRoutes) {
      await page.goto(route.path)
      await expect(page.locator('[data-ppg-game-phase="intro"]')).toBeVisible()
      await expect(page.locator('[data-ppg-game-start]')).toBeVisible()
      expectCleanCopy(await page.locator('main').first().innerText(), `${route.path} intro`)
      const gameHtml = await page.content()
      for (const key of forbiddenKeys) {
        expect(gameHtml, `${route.path} game HTML leaks ${key}`).not.toContain(key)
      }
      const flight = await readNextFlight(page)
      expect(flight.length, `${route.path} Next flight stream decoded`).toBeGreaterThan(100)
      for (const key of forbiddenKeys) {
        expect(flight, `${route.path} game flight payload leaks ${key}`).not.toContain(key)
      }
      const startItems = extractJsonArrayAfterKey(flight, 'items')
      expect(startItems, `${route.path} start payload items present in flight data`).toBeTruthy()
      expect(startItems!.length).toBeGreaterThan(0)
      for (const rawItem of startItems!) {
        const item = rawItem as Record<string, unknown>
        // ppg_game_start projects ONLY order_index, prompt_th and payload.
        expect(Object.keys(item).sort()).toEqual(['order_index', 'payload', 'prompt_th'])
        expect(Number.isInteger(item.order_index)).toBe(true)
        expect(item.order_index as number).toBeGreaterThanOrEqual(1)
        expect(item.order_index as number).toBeLessThanOrEqual(50)
        expect(typeof item.prompt_th).toBe('string')
        const payload = item.payload as Record<string, unknown>
        expect(payload.kind).toBe(route.template)
        if (route.template === 'slide_clinic') {
          expect(Object.keys(payload).sort()).toEqual(['kind', 'slide', 'tools', 'zones'])
          const slide = payload.slide as Record<string, unknown>
          expect(Object.keys(slide).sort()).toEqual(['lines', 'title_th'])
          expect(Array.isArray(slide.lines)).toBe(true)
          expect((slide.lines as unknown[]).length).toBeGreaterThan(0)
          const zones = payload.zones as Record<string, unknown>[]
          expect(zones).toHaveLength(2)
          for (const zone of zones) {
            expect(Object.keys(zone).sort()).toEqual(['key', 'label_th'])
          }
          const tools = payload.tools as Record<string, unknown>[]
          expect(tools.length).toBeGreaterThanOrEqual(4)
          expect(tools.length).toBeLessThanOrEqual(5)
          for (const tool of tools) {
            expect(Object.keys(tool).sort()).toEqual(['key', 'label_th'])
          }
        } else if (route.template === 'chart_lab') {
          expect(Object.keys(payload).sort()).toEqual([
            'axis_x_th',
            'axis_y_th',
            'chartOptions',
            'data',
            'elementOptions',
            'kind',
            'legend_th',
            'story_th',
            'title_th',
          ])
          for (const previewField of ['title_th', 'axis_x_th', 'axis_y_th', 'legend_th']) {
            expect(typeof payload[previewField], `chart_lab ${previewField}`).toBe('string')
            expect((payload[previewField] as string).trim().length).toBeGreaterThan(0)
          }
          const data = payload.data as Record<string, unknown>
          expect(Object.keys(data).sort()).toEqual(['labels', 'values'])
          expect(Array.isArray(data.labels)).toBe(true)
          expect(Array.isArray(data.values)).toBe(true)
          expect((data.labels as unknown[]).length).toBe((data.values as unknown[]).length)
          expect((data.labels as unknown[]).length).toBeGreaterThan(0)
          const chartOptions = payload.chartOptions as Record<string, unknown>[]
          expect(chartOptions).toHaveLength(4)
          for (const option of chartOptions) {
            expect(Object.keys(option).sort()).toEqual(['key', 'label_th'])
          }
          const elementOptions = payload.elementOptions as Record<string, unknown>[]
          expect(elementOptions).toHaveLength(4)
          for (const option of elementOptions) {
            expect(Object.keys(option).sort()).toEqual(['key', 'label_th'])
          }
        } else if (route.template === 'stage_cue') {
          expect(Object.keys(payload).sort()).toEqual(['cueOptions', 'kind', 'scene', 'slots'])
          const scene = payload.scene as Record<string, unknown>
          expect(Object.keys(scene).sort()).toEqual(['objects', 'title_th'])
          const objects = scene.objects as Record<string, unknown>[]
          expect(objects.length).toBeGreaterThanOrEqual(1)
          expect(objects.length).toBeLessThanOrEqual(10)
          for (const object of objects) {
            expect(Object.keys(object).sort()).toEqual(['key', 'label_th'])
          }
          const slots = payload.slots as Record<string, unknown>[]
          expect(slots).toHaveLength(3)
          const objectKeys = new Set(
            objects.map((object) => String(object.key)),
          )
          for (const slot of slots) {
            expect(Object.keys(slot).sort()).toEqual(['key', 'label_th', 'object_key'])
            expect(typeof slot.object_key).toBe('string')
            expect(objectKeys.has(slot.object_key as string)).toBe(true)
          }
          const cueOptions = payload.cueOptions as Record<string, unknown>[]
          expect(cueOptions.length).toBeGreaterThanOrEqual(4)
          expect(cueOptions.length).toBeLessThanOrEqual(5)
          for (const cue of cueOptions) {
            expect(Object.keys(cue).sort()).toEqual(['effect', 'key', 'label_th'])
            expect(stageEffects).toContain(cue.effect)
          }
        } else if (route.template === 'story_order') {
          expect(Object.keys(payload).sort()).toEqual([
            'cards',
            'kind',
            'scene_title_th',
            'slots',
          ])
          expect(typeof payload.scene_title_th).toBe('string')
          expect((payload.scene_title_th as string).trim().length).toBeGreaterThan(0)
          const slots = payload.slots as Record<string, unknown>[]
          const cards = payload.cards as Record<string, unknown>[]
          expect(slots.length).toBeGreaterThanOrEqual(4)
          expect(slots.length).toBeLessThanOrEqual(6)
          expect(cards).toHaveLength(slots.length)
          for (const slot of slots) {
            expect(Object.keys(slot).sort()).toEqual(['key', 'label_th'])
            expect(typeof slot.key).toBe('string')
            expect((slot.label_th as string).trim().length).toBeGreaterThan(0)
          }
          for (const card of cards) {
            expect(Object.keys(card).sort()).toEqual(['key', 'text_th'])
            expect(typeof card.key).toBe('string')
            expect((card.text_th as string).trim().length).toBeGreaterThan(0)
          }
        } else {
          expect(Object.keys(payload).sort()).toEqual([
            'groups',
            'headline_th',
            'kind',
            'surface',
          ])
          expect(hotspotSurfaces).toContain(payload.surface)
          expect(typeof payload.headline_th).toBe('string')
          expect((payload.headline_th as string).trim().length).toBeGreaterThan(0)
          const groups = payload.groups as Record<string, unknown>[]
          expect(groups.length).toBeGreaterThanOrEqual(1)
          expect(groups.length).toBeLessThanOrEqual(3)
          let hotspotCount = 0
          for (const group of groups) {
            expect(Object.keys(group).sort()).toEqual(['hotspots', 'key', 'label_th'])
            expect(typeof group.key).toBe('string')
            expect((group.label_th as string).trim().length).toBeGreaterThan(0)
            const hotspots = group.hotspots as Record<string, unknown>[]
            expect(hotspots.length).toBeGreaterThanOrEqual(1)
            expect(hotspots.length).toBeLessThanOrEqual(8)
            hotspotCount += hotspots.length
            for (const hotspot of hotspots) {
              expect(Object.keys(hotspot).sort()).toEqual(['key', 'label_th'])
              expect(typeof hotspot.key).toBe('string')
              expect((hotspot.label_th as string).trim().length).toBeGreaterThan(0)
            }
          }
          expect(hotspotCount).toBeGreaterThanOrEqual(4)
          expect(hotspotCount).toBeLessThanOrEqual(8)
        }
      }
    }

    // Chapter vs lesson metadata must be distinct, Thai, and route-specific.
    await page.goto('/course/chapter-01')
    const chapterTitle = await page.title()
    const chapterDescription = await page.locator('meta[name="description"]').getAttribute('content')
    await page.goto('/course/chapter-01/chapter-01-lesson-01')
    const lessonTitle = await page.title()
    const lessonDescription = await page.locator('meta[name="description"]').getAttribute('content')
    expect(chapterTitle).not.toBe(lessonTitle)
    expect(chapterDescription).not.toBe(lessonDescription)
    expect(chapterTitle).not.toBe(expectedTitle('course'))

    // Invalid keys render the Thai not-found surface, never normal content.
    for (const bad of [
      '/course/chapter-99',
      '/course/chapter-01/chapter-01-lesson-99',
      '/course/chapter-01/chapter-test/bogus',
    ]) {
      const response = await page.goto(bad)
      expect(response?.status(), `${bad} is not a server error`).toBeLessThan(500)
      await expect(page.locator('[data-ppg-not-found="true"]'), bad).toBeVisible()
      await expect(page.locator('h1').first(), bad).toContainText(t(['notFound', 'title']))
    }
  })

  test('learner role doors: /admin/users redirects home; teacher console denies', async ({ page }) => {
    await signIn(page, 'th', accounts.learners.two, '')

    await page.goto('/admin/users')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('#admin_consent_target_id')).toHaveCount(0)
    await expect(page.locator('[data-ppg-hub]').first()).toBeVisible()

    await page.goto('/admin/arcade')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.locator('[data-ppg-admin-cabinet]')).toHaveCount(0)

    await page.goto('/teacher/attendance')
    await expect(page).toHaveURL(/\/teacher\/attendance$/)
    await expect(page.locator('main').first()).toContainText(t(['attendance', 'states', 'denied']))
    await expect(page.locator('[data-ppg-attendance-create]')).toHaveCount(0)
  })

  test('soft navigation keeps Thai messages on /profile -> /change-password and /course -> chapter', async ({ page }) => {
    await signIn(page, 'th', accounts.learners.two, '')

    const setMarker = (value: number) =>
      page.evaluate((marker) => {
        ;(globalThis as { __ppgSpaMarker?: number }).__ppgSpaMarker = marker
      }, value)
    const readMarker = () =>
      page.evaluate(() => (globalThis as { __ppgSpaMarker?: number }).__ppgSpaMarker)

    await page.goto('/profile')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('a[href="/change-password"]').first()).toBeVisible()
    expectCleanCopy(await waitForMainContent(page), '/profile')
    await setMarker(1)
    await page.locator('a[href="/change-password"]').first().click()
    await expect(page).toHaveURL(/\/change-password$/)
    await expect(page.locator('main').first()).toContainText(t(['changePassword', 'intro']))
    expect(await readMarker(), 'client-side navigation (no full reload)').toBe(1)
    await page.waitForTimeout(200)
    expectCleanCopy(await page.locator('body').innerText(), '/change-password (soft navigation)')

    await page.goto('/course')
    await page.waitForLoadState('networkidle')
    await expect(page.locator('a[href="/course/chapter-01"]').first()).toBeVisible()
    expectCleanCopy(await waitForMainContent(page), '/course')
    await setMarker(2)
    await page.locator('a[href="/course/chapter-01"]').first().click()
    await expect(page).toHaveURL(/\/course\/chapter-01$/)
    await expect(page.locator('main').first()).toContainText(t(['lesson', 'list']))
    expect(await readMarker(), 'client-side navigation (no full reload)').toBe(2)
    await page.waitForTimeout(200)
    expectCleanCopy(await page.locator('body').innerText(), '/course/chapter-01 (soft navigation)')
  })
})

test.describe('TEST-01 teacher crawl + role doors', () => {
  test.setTimeout(180000)

  test('teacher key routes load cleanly; /admin/users falls back home; /teacher/attendance reachable', async ({ page }) => {
    await signIn(page, 'th', accounts.teacher, '')

    const routes: CrawlRoute[] = [
      { path: '/', titleKey: 'home' },
      {
        path: '/teacher/attendance',
        titleKey: 'teacherAttendance',
        snippet: ['attendance', 'title'],
      },
      {
        path: '/teacher/progress',
        titleKey: 'teacherProgress',
        snippet: ['teacherProgress', 'title'],
      },
      {
        path: '/teacher/students',
        titleKey: 'teacherStudents',
        snippet: ['studentAdmin', 'title'],
      },
      { path: '/teacher/review', titleKey: 'teacherProgress' },
      { path: '/profile', titleKey: 'profile', snippet: ['profile', 'enrolled'] },
      { path: '/admin/export', titleKey: 'adminExport' },
      { path: '/admin/provisioning', titleKey: 'adminProvisioning' },
      { path: '/health', titleKey: 'health', snippet: ['health', 'systemTitle'] },
    ]
    for (const route of routes) await expectCrawlPage(page, route)

    for (const adminOnly of ['/admin/users', '/admin/audit', '/admin/publication', '/admin/arcade']) {
      await page.goto(adminOnly)
      await expect(page, `${adminOnly} falls back home`).toHaveURL(/\/$/)
      await expect(page.locator('[data-ppg-staff-role="teacher"]')).toBeVisible()
      await expect(page.locator('#admin_consent_target_id')).toHaveCount(0)
    }

    await page.goto('/teacher/attendance')
    expect(new URL(page.url()).pathname).toBe('/teacher/attendance')
    await expect(page.locator('main').first()).toContainText(t(['attendance', 'title']))
  })
})

test.describe('TEST-01 admin crawl + role doors', () => {
  test.setTimeout(180000)

  test('admin key routes load cleanly; /admin/users reachable with legacy terms allowed where retained', async ({ page }) => {
    await signIn(page, 'th', accounts.admin, '')

    const routes: CrawlRoute[] = [
      { path: '/', titleKey: 'home' },
      {
        path: '/admin/users',
        titleKey: 'adminUsers',
        snippet: ['admin', 'users', 'title'],
        allowRetiredTerms: true,
      },
      { path: '/admin/audit', titleKey: 'adminAudit', allowRetiredTerms: true },
      { path: '/admin/publication', titleKey: 'adminPublication', allowRetiredTerms: true },
      { path: '/admin/export', titleKey: 'adminExport', allowRetiredTerms: true },
      { path: '/admin/provisioning', titleKey: 'adminProvisioning', allowRetiredTerms: true },
      {
        path: '/admin/arcade',
        titleKey: 'adminArcade',
        snippet: ['admin', 'arcadePreview', 'title'],
        allowRetiredTerms: true,
      },
      {
        path: '/teacher/attendance',
        titleKey: 'teacherAttendance',
        snippet: ['attendance', 'title'],
        allowRetiredTerms: true,
      },
      { path: '/teacher/progress', titleKey: 'teacherProgress', allowRetiredTerms: true },
      { path: '/teacher/students', titleKey: 'teacherStudents', allowRetiredTerms: true },
      { path: '/teacher/review', titleKey: 'teacherProgress', allowRetiredTerms: true },
      { path: '/profile', titleKey: 'profile', allowRetiredTerms: true },
      { path: '/health', titleKey: 'health', snippet: ['health', 'systemTitle'], allowRetiredTerms: true },
      { path: '/course', titleKey: 'course', allowRetiredTerms: true },
      { path: '/badges', titleKey: 'badges', allowRetiredTerms: true },
      { path: '/leaderboard', titleKey: 'leaderboard', allowRetiredTerms: true },
      { path: '/gallery', titleKey: 'gallery', allowRetiredTerms: true },
    ]
    for (const route of routes) await expectCrawlPage(page, route)

    await page.goto('/admin/users')
    await expect(page).toHaveURL(/\/admin\/users$/)
    await expect(page.locator('main').first()).toContainText(t(['admin', 'users', 'title']))
    await expect(page.locator('#admin_consent_target_id')).toBeVisible()

    await page.goto('/arcade')
    await expect(page.locator('[data-ppg-admin-preview-entry="true"]')).toBeVisible()
    await page.locator('[data-ppg-admin-preview-entry="true"]').click()
    await expect(page).toHaveURL(/\/admin\/arcade$/)
    await expect(page.locator('[data-ppg-admin-arcade="ready"]')).toBeVisible()

    await page.goto('/teacher/attendance')
    await expect(page).toHaveURL(/\/teacher\/attendance$/)
    await expect(page.locator('main').first()).toContainText(t(['attendance', 'title']))
  })
})
