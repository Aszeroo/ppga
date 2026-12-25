/**
 * Next.js inline RSC flight stream helpers for the e2e route crawl.
 *
 * Next emits `self.__next_f.push([type, payload])` script chunks where the
 * type is 0 = bootstrap, 1 = UTF-8 data string, 2 = form state, 3 = base64
 * binary (decoded as UTF-8 text). Only the data chunks contribute to the
 * readable flight stream. Malformed scripts or unknown chunk types throw so
 * a protocol change fails the e2e assertion loudly instead of silently
 * dropping the payload and weakening the leak check.
 */

const PUSH_MARKER = 'self.__next_f.push('
const BASE64_RE =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

/** Parse every `self.__next_f.push(<JSON array>)` call in one inline script. */
function parsePushCalls(script: string): unknown[][] {
  const calls: unknown[][] = []
  let from = 0
  while (from < script.length) {
    const markerIndex = script.indexOf(PUSH_MARKER, from)
    if (markerIndex === -1) break
    const start = markerIndex + PUSH_MARKER.length
    let depth = 0
    let inString = false
    let escaped = false
    let end = -1
    for (let i = start; i < script.length; i++) {
      const ch = script[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') inString = true
      else if (ch === '(') depth++
      else if (ch === ')') {
        if (depth === 0) {
          end = i
          break
        }
        depth--
      }
    }
    if (end === -1) {
      throw new Error('Malformed Next flight push script: unterminated call')
    }
    const raw = script.slice(start, end)
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      throw new Error(`Malformed Next flight push arguments: ${String(error)}`)
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('Next flight push arguments are not a non-empty array')
    }
    calls.push(parsed as unknown[])
    from = end + 1
  }
  return calls
}

/** Decode inline flight script texts into the concatenated readable stream. */
export function decodeNextFlightScripts(scripts: readonly string[]): string {
  const chunks: string[] = []
  const decoder = new TextDecoder('utf-8')
  for (const script of scripts) {
    for (const args of parsePushCalls(script)) {
      const type = args[0]
      if (type === 0 || type === 2) {
        // Bootstrap / form state chunks carry no flight data.
        continue
      }
      if (type === 1) {
        if (typeof args[1] !== 'string') {
          throw new Error('Next flight data chunk payload is not a string')
        }
        chunks.push(args[1])
        continue
      }
      if (type === 3) {
        if (typeof args[1] !== 'string' || !BASE64_RE.test(args[1])) {
          throw new Error('Next flight binary chunk payload is not valid base64')
        }
        const binary = atob(args[1])
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        chunks.push(decoder.decode(bytes))
        continue
      }
      throw new Error(
        `Unknown Next flight chunk type ${JSON.stringify(type)}; update the e2e flight decoder`,
      )
    }
  }
  return chunks.join('')
}

/** Extract the JSON array value that follows `"<key>":` (tolerating
 * whitespace after the colon) in the decoded Next flight stream (balanced
 * brackets, string-aware). Returns the first array whose entries look like
 * game start items. */
export function extractJsonArrayAfterKey(source: string, key: string): unknown[] | null {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const marker = new RegExp(`"${escapedKey}"\\s*:\\s*\\[`, 'g')
  let first: unknown[] | null = null
  let match: RegExpExecArray | null
  while ((match = marker.exec(source)) !== null) {
    const start = match.index + match[0].length - 1
    let depth = 0
    let inString = false
    let escaped = false
    let end = -1
    for (let i = start; i < source.length; i++) {
      const ch = source[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') inString = true
      else if (ch === '[') depth++
      else if (ch === ']') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end === -1) break
    try {
      const parsed: unknown = JSON.parse(source.slice(start, end + 1))
      if (Array.isArray(parsed)) {
        if (!first) first = parsed
        if (
          parsed.some(
            (entry) =>
              !!entry &&
              typeof entry === 'object' &&
              'prompt_th' in entry &&
              'order_index' in entry,
          )
        ) {
          return parsed
        }
      }
    } catch {
      // Not JSON; keep looking for the next occurrence.
    }
  }
  return first
}
