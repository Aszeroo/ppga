import { test, expect } from 'vitest'

import {
  findLessonInModule,
  isLessonKey,
  isModuleKey,
  lessonBelongsToModule,
  lessonModuleKey,
} from '../../lib/contentKeys'

/**
 * LEARN-04 pure key/ownership guards: canonical chapter/module formats,
 * lesson formats, lowercase-only canonical shape, parent mismatch and the
 * well-formed-but-nonexistent `chapter-99` case (format valid, existence is
 * decided server-side).
 */

test('module/chapter keys: chapter-NN and module-NN are valid; malformed shapes are not', () => {
  expect(isModuleKey('chapter-01')).toBe(true)
  expect(isModuleKey('chapter-09')).toBe(true)
  expect(isModuleKey('module-01')).toBe(true)
  expect(isModuleKey('module-10')).toBe(true)
  expect(isModuleKey('chapter-99')).toBe(true)
  expect(isModuleKey('chapter-1')).toBe(false)
  expect(isModuleKey('chapter-001')).toBe(false)
  expect(isModuleKey('chapter-01-lesson-01')).toBe(false)
  expect(isModuleKey('chapter-01/extra')).toBe(false)
  expect(isModuleKey('')).toBe(false)
  expect(isModuleKey('chapter-01 ')).toBe(false)
})

test('lesson keys: module/chapter-NN-lesson-NN is valid; partial or malformed shapes are not', () => {
  expect(isLessonKey('chapter-01-lesson-01')).toBe(true)
  expect(isLessonKey('chapter-09-lesson-12')).toBe(true)
  expect(isLessonKey('module-08-lesson-01')).toBe(true)
  expect(isLessonKey('module-08-lesson-99')).toBe(true)
  expect(isLessonKey('chapter-01')).toBe(false)
  expect(isLessonKey('chapter-1-lesson-1')).toBe(false)
  expect(isLessonKey('chapter-01-lesson-001')).toBe(false)
  expect(isLessonKey('lesson-01')).toBe(false)
  expect(isLessonKey('chapter-01-lesson-01-extra')).toBe(false)
  expect(isLessonKey('')).toBe(false)
})

test('case: canonical lowercase is required (the middleware lowercases and redirects)', () => {
  expect(isModuleKey('Chapter-01')).toBe(false)
  expect(isModuleKey('CHAPTER-01')).toBe(false)
  expect(isLessonKey('Chapter-01-Lesson-01')).toBe(false)
  expect(isLessonKey('chapter-01-LESSON-01')).toBe(false)
  expect(lessonBelongsToModule('CHAPTER-01', 'CHAPTER-01-LESSON-01')).toBe(false)
})

test('parent ownership: a lesson belongs only to its embedded parent key', () => {
  expect(lessonModuleKey('chapter-02-lesson-01')).toBe('chapter-02')
  expect(lessonModuleKey('module-08-lesson-03')).toBe('module-08')
  expect(lessonModuleKey('chapter-99-lesson-01')).toBe('chapter-99')
  expect(lessonModuleKey('not-a-lesson')).toBeNull()
  expect(lessonBelongsToModule('chapter-01', 'chapter-01-lesson-01')).toBe(true)
  expect(lessonBelongsToModule('module-01', 'module-01-lesson-02')).toBe(true)
  // The reported mismatch: chapter-01 parent with a chapter-02 lesson.
  expect(lessonBelongsToModule('chapter-01', 'chapter-02-lesson-01')).toBe(false)
  expect(lessonBelongsToModule('chapter-01', 'module-01-lesson-01')).toBe(false)
  expect(lessonBelongsToModule('chapter-01', 'chapter-01')).toBe(false)
  expect(lessonBelongsToModule('chapter-99', 'chapter-99-lesson-01')).toBe(true)
})

test('findLessonInModule: rejects cross-parent rows even if the RPC row names another module', () => {
  const lessons = [
    { lesson_key: 'chapter-01-lesson-01', module_key: 'chapter-01' },
    { lesson_key: 'chapter-02-lesson-01', module_key: 'chapter-02' },
  ]
  expect(findLessonInModule(lessons, 'chapter-01', 'chapter-01-lesson-01')).toEqual(lessons[0])
  expect(findLessonInModule(lessons, 'chapter-01', 'chapter-02-lesson-01')).toBeNull()
  expect(findLessonInModule(lessons, 'chapter-02', 'chapter-02-lesson-01')).toEqual(lessons[1])
  expect(findLessonInModule(lessons, 'chapter-99', 'chapter-99-lesson-01')).toBeNull()
  // A malformed row that carries the requested lesson key under the wrong parent is rejected.
  const forged = [{ lesson_key: 'chapter-01-lesson-01', module_key: 'chapter-02' }]
  expect(findLessonInModule(forged, 'chapter-01', 'chapter-01-lesson-01')).toBeNull()
  expect(findLessonInModule(forged, 'chapter-02', 'chapter-01-lesson-01')).toBeNull()
})
