#!/usr/bin/env node
/**
 * Check that public lesson slides are served with a long cache and the right
 * image content type. Read-only HEAD requests; no credentials are used.
 *
 * Usage:
 *   node scripts/check-slide-delivery.mjs <base-url> <storage/path> [more paths...]
 *   NEXT_PUBLIC_SUP_URL=https://<project>.supabase.co \
 *     node scripts/check-slide-delivery.mjs chapter-01/001.webp chapter-01/002.webp
 *
 * The base URL may be passed as the first argument when it starts with
 * http(s); otherwise NEXT_PUBLIC_SUP_URL is used. Each path is checked at
 * `<base>/storage/v1/object/public/ppg-lesson-slides/<path>`.
 *
 * Pass criteria per object:
 *   - HTTP 200
 *   - content-type starts with image/
 *   - cache-control contains max-age=<seconds> of at least 30 days
 * Exits 1 if any object fails.
 */
const BUCKET = 'ppg-lesson-slides'
const MIN_MAX_AGE = 60 * 60 * 24 * 30

function parseArgs(argv) {
  let base = (process.env.NEXT_PUBLIC_SUP_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '')
  const rest = [...argv]
  if (rest[0] && /^https?:\/\//i.test(rest[0])) {
    base = rest.shift().replace(/\/+$/, '')
  }
  const paths = rest.filter((value) => !value.startsWith('-'))
  return { base, paths }
}

async function checkOne(base, path) {
  const url = `${base}/storage/v1/object/public/${BUCKET}/${path.replace(/^\/+/, '')}`
  let response
  try {
    response = await fetch(url, { method: 'HEAD' })
  } catch (error) {
    return { ok: false, reason: `request failed: ${error instanceof Error ? error.message : String(error)}` }
  }
  const contentType = response.headers.get('content-type') || ''
  const cacheControl = response.headers.get('cache-control') || ''
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl)
  const maxAge = maxAgeMatch ? Number.parseInt(maxAgeMatch[1], 10) : 0

  if (response.status !== 200) {
    return { ok: false, reason: `HTTP ${response.status}`, contentType, cacheControl }
  }
  if (!contentType.toLowerCase().startsWith('image/')) {
    return { ok: false, reason: `unexpected content-type "${contentType || 'missing'}"`, contentType, cacheControl }
  }
  if (!maxAgeMatch || maxAge < MIN_MAX_AGE) {
    return {
      ok: false,
      reason: `cache-control "${cacheControl || 'missing'}" has no max-age >= ${MIN_MAX_AGE}s`,
      contentType,
      cacheControl,
    }
  }
  return { ok: true, contentType, cacheControl, maxAge }
}

async function main() {
  const { base, paths } = parseArgs(process.argv.slice(2))
  if (!base || !/^https?:\/\//i.test(base)) {
    throw new Error('Missing base URL. Pass it as an argument or set NEXT_PUBLIC_SUP_URL.')
  }
  if (paths.length === 0) {
    throw new Error('Pass at least one storage path to check.')
  }

  let failures = 0
  for (const path of paths) {
    const result = await checkOne(base, path)
    if (result.ok) {
      process.stdout.write(`OK ${path} content-type=${result.contentType} cache-control="${result.cacheControl}"\n`)
    } else {
      failures += 1
      process.stderr.write(`FAIL ${path}: ${result.reason}\n`)
    }
  }
  process.stdout.write(`Checked ${paths.length} object(s), ${failures} failure(s).\n`)
  return failures > 0 ? 1 : 0
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
