import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * LEARN-04 static guards: Thai not-found pages exist with an h1 and back
 * links, the course/module/lesson surfaces never render raw `detail`
 * diagnostics, and the Thai message bundle carries the not-found/locked copy.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

test('Thai not-found pages: locale Shell page + root page both carry h1 and back links', () => {
  const localeNotFound = read('app/[locale]/not-found.tsx')
  expect(localeNotFound).toContain("getTranslations('notFound')")
  expect(localeNotFound).toContain('<h1')
  expect(localeNotFound).toContain('href="/course"')
  expect(localeNotFound).toContain('href="/"')

  const rootNotFound = read('app/not-found.tsx')
  expect(rootNotFound).toContain('<h1')
  expect(rootNotFound).toContain('href="/course"')
  expect(rootNotFound).toContain('href="/"')
  expect(rootNotFound).toContain('data-ppg-not-found')
})

test('course, module, lesson and game pages do not render raw detail diagnostics', () => {
  for (const file of [
    'app/[locale]/course/page.tsx',
    'app/[locale]/course/[moduleKey]/page.tsx',
    'app/[locale]/course/[moduleKey]/[lessonKey]/page.tsx',
    'app/[locale]/course/[moduleKey]/chapter-test/[phase]/page.tsx',
    'app/[locale]/course/[moduleKey]/game/page.tsx',
  ]) {
    const src = read(file)
    if (file === 'app/[locale]/course/[moduleKey]/game/page.tsx') {
      // The game page compares the stable gate token for state mapping only;
      // the raw value is never interpolated into JSX.
      expect(src).toContain("start.detail === 'gate_closed'")
      expect(src, file).not.toMatch(/\{\s*(?:start|catalog)\.detail\s*\}/)
    } else {
      expect(src, file).not.toMatch(/\.detail\b/)
    }
    expect(src, file).not.toContain('detail={')
  }
  const hud = read('components/XPHud.tsx')
  expect(hud).not.toMatch(/\.detail\b/)
})

test('course routes validate keys and ownership server-side before rendering', () => {
  const modulePage = read('app/[locale]/course/[moduleKey]/page.tsx')
  expect(modulePage).toContain('isModuleKey(moduleKey)')
  expect(modulePage).toContain('notFound()')
  expect(modulePage).toContain("state.status === 'not-found'")

  const lessonPage = read('app/[locale]/course/[moduleKey]/[lessonKey]/page.tsx')
  expect(lessonPage).toContain('isModuleKey(moduleKey)')
  expect(lessonPage).toContain('isLessonKey(lessonKey)')
  expect(lessonPage).toContain('lessonBelongsToModule(moduleKey, lessonKey)')
  expect(lessonPage).toContain('findLessonInModule')
  expect(lessonPage).toContain('notFound()')

  const gamePage = read('app/[locale]/course/[moduleKey]/game/page.tsx')
  expect(gamePage).toContain('isChapterKey(moduleKey)')
  expect(gamePage).toContain('notFound()')

  const chapterTest = read('lib/sup/chapterTest.ts')
  expect(chapterTest).toContain("m.includes('chapter_missing')")
  expect(chapterTest).toContain("return { status: 'not-found'")
  expect(chapterTest).toContain("m.includes('chapter_locked')")
})

test('Thai messages carry not-found copy and locked state copy', () => {
  const messages = JSON.parse(read('messages/th.json')) as {
    notFound: Record<string, string>
    chapterTest: { states: Record<string, string> }
    lesson: { states: Record<string, string> }
  }
  for (const key of ['title', 'body', 'linkCourse', 'linkHome']) {
    expect(messages.notFound[key]?.length).toBeGreaterThan(0)
  }
  expect(messages.chapterTest.states.locked?.length).toBeGreaterThan(0)
  expect(messages.lesson.states.locked?.length).toBeGreaterThan(0)
})
