import { test, expect } from 'vitest'

import {
  clampSlideIndex,
  lessonStorageKey,
  readStoredIndex,
  slideStorageKey,
  stepSlideIndex,
  writeStoredIndex,
  type StorageLike,
} from '../../lib/persistPosition'

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { store: Record<string, string> } {
  const store = { ...initial }
  return {
    store,
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => {
      store[key] = value
    },
  }
}

test('clampSlideIndex always lands inside the collection (empty maps to 0)', () => {
  expect(clampSlideIndex(0, 0)).toBe(0)
  expect(clampSlideIndex(3, 0)).toBe(0)
  expect(clampSlideIndex(1, 3)).toBe(1)
  expect(clampSlideIndex(-4, 3)).toBe(0)
  expect(clampSlideIndex(9, 3)).toBe(2)
  expect(clampSlideIndex(Number.NaN, 3)).toBe(0)
  expect(clampSlideIndex(1.9, 3)).toBe(1)
  expect(clampSlideIndex(1, Number.NaN)).toBe(0)
})

test('stepSlideIndex advances by one and hard-stops at both ends', () => {
  expect(stepSlideIndex(0, 1, 3)).toBe(1)
  expect(stepSlideIndex(1, 1, 3)).toBe(2)
  expect(stepSlideIndex(2, 1, 3)).toBe(2)
  expect(stepSlideIndex(0, -1, 3)).toBe(0)
  expect(stepSlideIndex(2, -1, 3)).toBe(1)
  expect(stepSlideIndex(0, 5, 3)).toBe(2)
  expect(stepSlideIndex(0, 1, 0)).toBe(0)
})

test('readStoredIndex returns null for absent, malformed or empty collections and clamps stale values', () => {
  const storage = memoryStorage({ a: '2', bad: 'nope', neg: '-1', huge: '99', empty: '' })
  expect(readStoredIndex(storage, 'missing', 3)).toBeNull()
  expect(readStoredIndex(storage, 'bad', 3)).toBeNull()
  expect(readStoredIndex(storage, 'empty', 3)).toBeNull()
  expect(readStoredIndex(storage, 'a', 3)).toBe(2)
  expect(readStoredIndex(storage, 'neg', 3)).toBe(0)
  expect(readStoredIndex(storage, 'huge', 3)).toBe(2)
  expect(readStoredIndex(storage, 'a', 0)).toBeNull()
  expect(readStoredIndex(null, 'a', 3)).toBeNull()
})

test('readStoredIndex and writeStoredIndex swallow broken storage', () => {
  const broken: StorageLike = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('quota')
    },
  }
  expect(readStoredIndex(broken, 'a', 3)).toBeNull()
  expect(() => writeStoredIndex(broken, 'a', 1)).not.toThrow()
  expect(() => writeStoredIndex(null, 'a', 1)).not.toThrow()
})

test('writeStoredIndex persists a clamped-friendly string and keys are scoped per item', () => {
  const storage = memoryStorage()
  writeStoredIndex(storage, slideStorageKey('chapter-01'), 2)
  writeStoredIndex(storage, lessonStorageKey('chapter-01-lesson-01'), 4)
  expect(storage.store['ppg:slides:chapter-01']).toBe('2')
  expect(storage.store['ppg:lesson:chapter-01-lesson-01']).toBe('4')
  expect(readStoredIndex(storage, slideStorageKey('chapter-01'), 3)).toBe(2)
  expect(readStoredIndex(storage, lessonStorageKey('chapter-01-lesson-01'), 6)).toBe(4)
})
