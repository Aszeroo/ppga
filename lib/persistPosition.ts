/**
 * Pure helpers for remembering where a reader is (slide gallery position and
 * lesson step) across a reload or back/forward navigation.
 *
 * Only `sessionStorage` is used: the position is per-tab and never shared
 * across learners or devices. Every helper is total (clamps out-of-range or
 * malformed values) and never throws when storage is unavailable or disabled
 * (private modes, SSR, quota errors), and the caller simply starts from the
 * default position.
 */

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Clamp an index into `[0, total - 1]`. An empty collection maps to 0. */
export function clampSlideIndex(index: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0
  const size = Math.floor(total)
  if (!Number.isFinite(index)) return 0
  const whole = Math.trunc(index)
  if (whole < 0) return 0
  if (whole >= size) return size - 1
  return whole
}

/**
 * Move by `delta` with hard stops at both ends (never wraps). A delta that
 * overshoots an end lands ON that end, so a burst of rapid clicks cannot
 * escape the range.
 */
export function stepSlideIndex(index: number, delta: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0
  const size = Math.floor(total)
  const base = clampSlideIndex(index, size)
  const move = Number.isFinite(delta) ? Math.trunc(delta) : 0
  const next = base + move
  if (next < 0) return 0
  if (next >= size) return size - 1
  return next
}

/** Read a stored index; returns `null` when absent/malformed or `total <= 0`. */
export function readStoredIndex(
  storage: StorageLike | null | undefined,
  key: string,
  total: number,
): number | null {
  if (!storage || !Number.isFinite(total) || total <= 0) return null
  try {
    const raw = storage.getItem(key)
    if (raw === null || raw.trim() === '') return null
    const parsed = Number.parseInt(raw, 10)
    if (!Number.isFinite(parsed)) return null
    return clampSlideIndex(parsed, total)
  } catch {
    return null
  }
}

/** Persist an index; storage failures are swallowed (best-effort only). */
export function writeStoredIndex(
  storage: StorageLike | null | undefined,
  key: string,
  index: number,
): void {
  if (!storage) return
  try {
    storage.setItem(key, String(index))
  } catch {
    // quota / disabled storage: position memory is a convenience, not state
  }
}

/** `window.sessionStorage` when available, otherwise `null`. */
export function sessionStorageOrNull(): StorageLike | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export function slideStorageKey(moduleKey: string): string {
  return `ppg:slides:${moduleKey}`
}

export function lessonStorageKey(lessonKey: string): string {
  return `ppg:lesson:${lessonKey}`
}
