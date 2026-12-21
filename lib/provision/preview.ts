import {
  parseRoster,
  provisionLineSchema,
  type ProvisionLine,
} from './roster'

/**
 * Pure client-safe provisioning preview (ADMIN-05): the same parse/validate
 * rules the server route applies (`lib/provision/roster.ts`, shared verbatim),
 * plus the duplicate check against the handles the page already loaded under
 * the caller's session JWT. No server-only import — the client component and
 * the unit tests import this module directly.
 */
export const ROSTER_MAX_CHARS = 8192
export const STUDENT_ID_MAX_CHARS = 50
export const FULL_NAME_MAX_CHARS = 80

export interface ProvisionPreviewCounts {
  create: number
  duplicate: number
  malformed: number
}

export interface RosterPreview {
  lines: ProvisionLine[]
  counts: ProvisionPreviewCounts
  charCount: number
  tooLong: boolean
}

export interface SinglePreview {
  lines: ProvisionLine[]
  counts: ProvisionPreviewCounts
  line: ProvisionLine
}

function existingSet(existingHandles: readonly string[]): Set<string> {
  return new Set(existingHandles.map((handle) => handle.toLowerCase()))
}

function countLines(lines: readonly ProvisionLine[]): ProvisionPreviewCounts {
  const counts: ProvisionPreviewCounts = { create: 0, duplicate: 0, malformed: 0 }
  for (const line of lines) {
    if (line.result === 'created') counts.create += 1
    else if (line.result === 'duplicate') counts.duplicate += 1
    else counts.malformed += 1
  }
  return counts
}

/** Parse and classify a roster paste BEFORE submitting: blank rows are
 * skipped, within-paste duplicates and existing-account duplicates are both
 * `duplicate`, malformed rows stay visible as `malformed` so the admin sees
 * exactly what will happen. */
export function previewRoster(
  text: string,
  existingHandles: readonly string[] = [],
): RosterPreview {
  const existing = existingSet(existingHandles)
  const lines = parseRoster(text).map((line): ProvisionLine => {
    if (line.result === 'created' && existing.has(line.student_id.toLowerCase())) {
      return { ...line, result: 'duplicate' }
    }
    return line
  })
  return {
    lines,
    counts: countLines(lines),
    charCount: text.length,
    tooLong: text.length > ROSTER_MAX_CHARS,
  }
}

/** Classify one single-add row with the same schemas and trim rules. */
export function previewSingle(
  studentId: string,
  fullName: string,
  existingHandles: readonly string[] = [],
): SinglePreview {
  const id = studentId.trim().toLowerCase()
  const name = fullName.trim()
  const parsed = provisionLineSchema.safeParse({ student_id: id, full_name: name })
  let line: ProvisionLine
  if (!parsed.success) {
    line = { student_id: id, full_name: name, result: 'malformed' }
  } else if (existingSet(existingHandles).has(parsed.data.student_id.toLowerCase())) {
    line = {
      student_id: parsed.data.student_id,
      full_name: parsed.data.full_name,
      result: 'duplicate',
    }
  } else {
    line = {
      student_id: parsed.data.student_id,
      full_name: parsed.data.full_name,
      result: 'created',
    }
  }
  const lines = [line]
  return { lines, counts: countLines(lines), line }
}
