/**
 * Pure publication-console helpers (no server-only, no React): the chapter /
 * lesson key validation shared with the route schema, the course-vs-legacy
 * grouping that keeps duplicate order numbers from colliding, and the row
 * types the server catalog read hands to the client console.
 */

import { isLessonKey, isModuleKey } from '../contentKeys'

export type PublicationState = 'draft' | 'published' | 'archived'

export interface PublicationLessonRow {
  lesson_key: string
  module_key: string
  order_index: number
  title_th: string
  title_en: string
  publication_state?: PublicationState
}

export interface PublicationModuleRow {
  module_key: string
  order_index: number
  skill_domain?: string
  title_th: string
  title_en: string
  summary_th?: string
  summary_en?: string
  publication_state?: PublicationState
  lock_state?: 'open' | 'locked'
  lessons?: PublicationLessonRow[]
}

export type PublicationScope = 'chapter' | 'legacy'

export interface PublicationGroup {
  scope: PublicationScope
  modules: PublicationModuleRow[]
}

/** Canonical target keys: chapter/module + optional lesson. */
export function isPublicationKey(value: string): boolean {
  return isModuleKey(value) || isLessonKey(value)
}

export type PublicationKeyValidation =
  | { ok: true; key: string }
  | { ok: false; reason: 'required' | 'invalid' }

/** Inline validation for the publication target-key input. */
export function validatePublicationKey(raw: string): PublicationKeyValidation {
  const key = raw.trim()
  if (key === '') return { ok: false, reason: 'required' }
  if (!isPublicationKey(key)) return { ok: false, reason: 'invalid' }
  return { ok: true, key }
}

/**
 * The active course's chapters carry `chapter-*` keys; the soft-archived
 * legacy course keeps `module-*` keys. Grouping by scope (not by raw number)
 * tells an admin exactly which course a row belongs to, and the exact key is
 * shown on every row.
 */
export function publicationScopeForModule(moduleKey: string): PublicationScope {
  return moduleKey.startsWith('chapter-') ? 'chapter' : 'legacy'
}

function sortModules(modules: readonly PublicationModuleRow[]): PublicationModuleRow[] {
  return [...modules]
    .sort((a, b) => {
      if (a.order_index !== b.order_index) return a.order_index - b.order_index
      return a.module_key.localeCompare(b.module_key)
    })
    .map((item) => ({
      ...item,
      lessons: item.lessons
        ? [...item.lessons].sort((a, b) => {
            if (a.order_index !== b.order_index) return a.order_index - b.order_index
            return a.lesson_key.localeCompare(b.lesson_key)
          })
        : [],
    }))
}

/** Group modules into the active course (chapters) and the legacy course. */
export function groupPublicationModules(
  modules: readonly PublicationModuleRow[],
): PublicationGroup[] {
  const chapters: PublicationModuleRow[] = []
  const legacy: PublicationModuleRow[] = []
  for (const item of modules) {
    if (publicationScopeForModule(item.module_key) === 'chapter') chapters.push(item)
    else legacy.push(item)
  }
  const groups: PublicationGroup[] = []
  if (chapters.length > 0) {
    groups.push({ scope: 'chapter', modules: sortModules(chapters) })
  }
  if (legacy.length > 0) {
    groups.push({ scope: 'legacy', modules: sortModules(legacy) })
  }
  return groups
}

/** The tone bucket for a publication state (state is never colour alone). */
export function publicationTone(
  state: PublicationState | undefined,
): 'success' | 'locked' | 'warning' {
  if (state === 'published') return 'success'
  if (state === 'archived') return 'locked'
  return 'warning'
}
