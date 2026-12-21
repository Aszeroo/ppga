import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'

import {
  groupPublicationModules,
  isPublicationKey,
  publicationScopeForModule,
  publicationTone,
  validatePublicationKey,
  type PublicationModuleRow,
} from '../../lib/admin/publication'

/**
 * ADMIN-03 pure guards: chapter/module/lesson key validation, the active
 * course vs legacy course grouping (duplicate order numbers never collide),
 * exact keys + Thai copy in the console, and the toggle route/UI accepting
 * chapter and lesson targets.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

const modules: PublicationModuleRow[] = [
  {
    module_key: 'module-01',
    order_index: 1,
    title_th: 'legacy one',
    title_en: 'legacy one',
    publication_state: 'archived',
    lock_state: 'locked',
    lessons: [
      {
        lesson_key: 'module-01-lesson-01',
        module_key: 'module-01',
        order_index: 1,
        title_th: 'legacy lesson',
        title_en: 'legacy lesson',
        publication_state: 'archived',
      },
    ],
  },
  {
    module_key: 'chapter-01',
    order_index: 1,
    title_th: 'chapter one',
    title_en: 'chapter one',
    publication_state: 'published',
    lock_state: 'open',
    lessons: [
      {
        lesson_key: 'chapter-01-lesson-02',
        module_key: 'chapter-01',
        order_index: 2,
        title_th: 'chapter lesson two',
        title_en: 'chapter lesson two',
        publication_state: 'draft',
      },
      {
        lesson_key: 'chapter-01-lesson-01',
        module_key: 'chapter-01',
        order_index: 1,
        title_th: 'chapter lesson one',
        title_en: 'chapter lesson one',
        publication_state: 'published',
      },
    ],
  },
  {
    module_key: 'chapter-02',
    order_index: 2,
    title_th: 'chapter two',
    title_en: 'chapter two',
    publication_state: 'draft',
    lock_state: 'locked',
    lessons: [],
  },
]

test('publication target keys: chapters, modules and their lessons are valid; legacy-only shapes are not', () => {
  for (const key of [
    'chapter-01',
    'chapter-09',
    'chapter-01-lesson-01',
    'chapter-09-lesson-12',
    'module-01',
    'module-11',
    'module-01-lesson-01',
  ]) {
    expect(isPublicationKey(key), key).toBe(true)
    expect(validatePublicationKey(key), key).toEqual({ ok: true, key })
  }
  for (const key of ['', '   ', 'draft-01', 'chapter-1', 'chapter-01-lesson-1', 'lesson-01', 'chapter-01/extra', 'Chapter-01']) {
    expect(isPublicationKey(key), key).toBe(false)
  }
  expect(validatePublicationKey('')).toEqual({ ok: false, reason: 'required' })
  expect(validatePublicationKey('draft-01')).toEqual({ ok: false, reason: 'invalid' })
  expect(validatePublicationKey('  chapter-01-lesson-02  ')).toEqual({
    ok: true,
    key: 'chapter-01-lesson-02',
  })
})

test('module scope: chapter-* is the active course; module-* is legacy', () => {
  expect(publicationScopeForModule('chapter-01')).toBe('chapter')
  expect(publicationScopeForModule('chapter-01-lesson-01')).toBe('chapter')
  expect(publicationScopeForModule('module-01')).toBe('legacy')
})

test('groupPublicationModules separates active chapters from legacy modules and sorts rows/lessons', () => {
  const groups = groupPublicationModules(modules)
  expect(groups.map((g) => g.scope)).toEqual(['chapter', 'legacy'])
  expect(groups[0].modules.map((m) => m.module_key)).toEqual(['chapter-01', 'chapter-02'])
  expect(groups[1].modules.map((m) => m.module_key)).toEqual(['module-01'])
  // Both groups can carry order_index 1 without colliding.
  expect(groups[0].modules[0].order_index).toBe(1)
  expect(groups[1].modules[0].order_index).toBe(1)
  // Lessons sort by order_index inside their module.
  expect(groups[0].modules[0].lessons?.map((l) => l.lesson_key)).toEqual([
    'chapter-01-lesson-01',
    'chapter-01-lesson-02',
  ])
  expect(groupPublicationModules([])).toEqual([])
})

test('publicationTone maps draft/published/archived without colour-only meaning', () => {
  expect(publicationTone('published')).toBe('success')
  expect(publicationTone('archived')).toBe('locked')
  expect(publicationTone('draft')).toBe('warning')
  expect(publicationTone(undefined)).toBe('warning')
})

test('console + route wiring: exact keys, chapter/lesson acceptance, Thai copy, grouping', () => {
  const page = read('app/[locale]/admin/publication/page.tsx')
  expect(page).toContain('readPublicationCatalogViaRpc')
  expect(page).toContain('action="/api/curriculum/publication"')
  expect(page).toContain('force-dynamic')

  const client = read('app/[locale]/admin/publication/PublicationConsole.tsx')
  expect(client).toContain('validatePublicationKey')
  expect(client).toContain('groupPublicationModules')
  expect(client).toContain('data-ppg-publication-group')
  expect(client).toContain('data-ppg-publication-row')
  expect(client).toContain('admin_publication_key')
  expect(client).toContain('admin_publication_state')
  expect(client).toContain('data-ppg-admin-form="publication"')
  expect(client).not.toContain('pattern=')
  expect(client).toContain('noValidate')

  const lib = read('lib/sup/curriculum.ts')
  expect(lib).toContain('readPublicationCatalogViaRpc')
  expect(lib).toContain("from('ppg_lessons')")

  const route = read('app/api/curriculum/publication/route.ts')
  expect(route).toContain('contentKeySchema')
  expect(route).toContain('publicationStateSchema')
  expect(route).toContain('adminMutationHttpStatus')
  const schemaSource = read('lib/sup/curriculum.ts')
  expect(schemaSource).toContain('chapter-\\d{2}')
  expect(schemaSource).toContain('-\\d{2}-lesson-\\d{2}')
})

test('Thai publication copy has no leftover English state/audit labels', () => {
  const th = JSON.parse(read('messages/th.json')) as {
    admin: { publication: Record<string, string> }
  }
  const pub = th.admin.publication
  const all = Object.values(pub).join('\n')
  expect(all).not.toMatch(/invisible|audit log|мишен|draft \(|archived \(|open|locked/i)
  expect(pub.draft).toBeTruthy()
  expect(pub.published).toBeTruthy()
  expect(pub.archived).toBeTruthy()
  expect(pub.groupActive).toBeTruthy()
  expect(pub.groupLegacy).toBeTruthy()
  expect(pub.scopeChapter).toBeTruthy()
  expect(pub.scopeLegacy).toBeTruthy()
  expect(pub.scopeLesson).toBeTruthy()
  expect(pub.lockOpen).toBeTruthy()
  expect(pub.lockLocked).toBeTruthy()
  expect(pub.invalidKey).toBeTruthy()
  expect(pub.confirm).toBeTruthy()
})
