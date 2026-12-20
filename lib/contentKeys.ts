/**
 * Pure curricular key validation + parent ownership helpers (LEARN-04).
 *
 * Public URLs are canonical lowercase (the middleware lowercases and 308s
 * non-canonical paths before the rewrite), and the database RPCs match keys
 * case-sensitively. These helpers keep the same canonical shape so a
 * malformed or cross-parent route is rejected before any RPC runs. No server
 * imports, unit-testable like `lib/chapterTest.ts`.
 */

const MODULE_KEY_RE = /^(?:module|chapter)-\d{2}$/
const LESSON_KEY_RE = /^(?:module|chapter)-\d{2}-lesson-\d{2}$/
const LESSON_PARENT_RE = /^((?:module|chapter)-\d{2})-lesson-\d{2}$/

/** Whether the value is a canonical chapter/module key (`chapter-01`). */
export function isModuleKey(key: string): boolean {
  return MODULE_KEY_RE.test(key)
}

/** Whether the value is a canonical lesson key (`chapter-01-lesson-01`). */
export function isLessonKey(key: string): boolean {
  return LESSON_KEY_RE.test(key)
}

/** The parent module/chapter key embedded in a lesson key, or null. */
export function lessonModuleKey(lessonKey: string): string | null {
  const match = LESSON_PARENT_RE.exec(lessonKey)
  return match ? match[1] : null
}

/** Whether a lesson key belongs to the given parent module/chapter key. */
export function lessonBelongsToModule(moduleKey: string, lessonKey: string): boolean {
  if (!isModuleKey(moduleKey) || !isLessonKey(lessonKey)) return false
  return lessonModuleKey(lessonKey) === moduleKey
}

interface LessonIdentity {
  lesson_key: string
  module_key: string
}

/**
 * Select the requested lesson row only when the key pair is valid AND the
 * returned row names the same parent module. A mismatched pair or a row from
 * another module yields null (never the wrong lesson under a chapter).
 */
export function findLessonInModule<T extends LessonIdentity>(
  lessons: readonly T[],
  moduleKey: string,
  lessonKey: string,
): T | null {
  if (!lessonBelongsToModule(moduleKey, lessonKey)) return null
  return lessons.find((row) => row.lesson_key === lessonKey && row.module_key === moduleKey) ?? null
}
