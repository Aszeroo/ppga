#!/usr/bin/env node
/**
 * Upload lesson slide images to the public `ppg-lesson-slides` Storage bucket
 * with a long-lived cache policy (cacheControl max-age, default one year).
 *
 * Why this exists: the gallery's slides are read straight from the public
 * bucket URL. Objects uploaded with the default 1-hour cache make repeat
 * visits re-download the deck. Re-upload the existing exported slide files
 * once with this script so repeat visits reuse the browser/CDN cache.
 *
 * Source layout mirrors `storage_path`: `<source>/chapter-01/001.webp`
 * uploads to bucket key `chapter-01/001.webp`. Only image files (.webp, .png,
 * .jpg, .jpeg, .avif) are read, recursively. The source directory MUST be
 * outside this repository: the script refuses any path inside the repo,
 * including the owner's Thai-named content folder (OWNER_CONTENT_FOLDER
 * below). It never writes local files; it only uploads over HTTPS to the
 * configured Supabase project. Existing objects are only overwritten when
 * `--upsert` is passed explicitly.
 *
 * Credentials (service role; never commit or print):
 *   SUPABASE_URL (or NEXT_PUBLIC_SUP_URL)
 *   SUPABASE_SERVICE_ROLE_KEY (or SUP_SERVICE_ROLE_KEY)
 *
 * Usage:
 *   node scripts/upload-lesson-slides.mjs <source-dir> --dry-run
 *   node scripts/upload-lesson-slides.mjs <source-dir> --upsert
 *   node --env-file=.env.local scripts/upload-lesson-slides.mjs <source-dir> --upsert
 *
 * Options:
 *   --dry-run              print the planned uploads, make no network calls
 *   --upsert               overwrite existing objects (needed to refresh headers)
 *   --cache-control <sec>  max-age seconds, default 31536000 (one year)
 *   --thumb-dir <dir>      optional thumbnail variant tree; uploaded under
 *                          `thumbs/<relative path>`
 *   --width <w>=<dir>      optional width variant tree (repeatable); uploaded
 *                          under `w<w>/<relative path>`
 *
 * Example with optional variants:
 *   node scripts/upload-lesson-slides.mjs ~/exports/slides \
 *     --upsert \
 *     --thumb-dir ~/exports/slides-thumbs \
 *     --width 800=~/exports/slides-800
 *
 * After uploading, check the public headers with:
 *   node scripts/check-slide-delivery.mjs <base-url> <storage/path> [...]
 */
import { createClient } from '@supabase/supabase-js'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const BUCKET = 'ppg-lesson-slides'
const DEFAULT_CACHE_CONTROL = '31536000'
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OWNER_CONTENT_FOLDER = '\u0e40\u0e19\u0e37\u0e49\u0e2d\u0e2b\u0e32'

const IMAGE_TYPES = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif',
}

function usage() {
  return [
    'Usage: node scripts/upload-lesson-slides.mjs <source-dir> [options]',
    '',
    'Options:',
    '  --dry-run              print planned uploads without network calls',
    '  --upsert               overwrite existing objects',
    '  --cache-control <sec>  max-age seconds (default 31536000)',
    '  --thumb-dir <dir>      upload thumbnails under thumbs/<relative path>',
    '  --width <w>=<dir>      upload width variants under w<w>/<relative path>',
    '',
    'Environment: SUPABASE_URL (or NEXT_PUBLIC_SUP_URL), and',
    'SUPABASE_SERVICE_ROLE_KEY (or SUP_SERVICE_ROLE_KEY).',
  ].join('\n')
}

function parseArgs(argv) {
  const options = {
    source: null,
    thumbDir: null,
    widthDirs: [],
    dryRun: false,
    upsert: false,
    cacheControl: DEFAULT_CACHE_CONTROL,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--upsert') options.upsert = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--thumb-dir') {
      const value = argv[++i]
      if (!value) throw new Error('--thumb-dir expects a directory')
      options.thumbDir = value
    } else if (arg === '--width') {
      const pair = argv[++i] ?? ''
      const eq = pair.indexOf('=')
      if (eq <= 0 || eq === pair.length - 1) throw new Error('--width expects <width>=<directory>')
      const width = pair.slice(0, eq)
      if (!/^\d+$/.test(width)) throw new Error('--width width must be digits')
      options.widthDirs.push({ width, dir: pair.slice(eq + 1) })
    } else if (arg === '--cache-control') {
      const value = argv[++i] ?? ''
      if (!/^\d+$/.test(value)) throw new Error('--cache-control expects seconds as digits')
      options.cacheControl = value
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`)
    } else if (!options.source) {
      options.source = arg
    } else {
      throw new Error(`Unexpected argument: ${arg}`)
    }
  }
  return options
}

function isInside(parent, child) {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

async function assertOutsideRepo(dirPath, label, repoRootReal) {
  const resolved = await realpath(resolve(dirPath)).catch(() => {
    throw new Error(`${label} does not exist: ${dirPath}`)
  })
  const info = await stat(resolved)
  if (!info.isDirectory()) throw new Error(`${label} is not a directory: ${dirPath}`)
  if (isInside(repoRootReal, resolved)) {
    // Never read any repository-local directory, especially the owner's
    // checked-in content folder (`OWNER_CONTENT_FOLDER`).
    const ownerFolder = resolved.split(sep).includes(OWNER_CONTENT_FOLDER)
    throw new Error(
      ownerFolder
        ? `Refusing ${resolved}: the owner content folder inside the repo is never read or written.`
        : `${label} must be outside the repository. Refusing ${resolved}.`,
    )
  }
  return resolved
}

async function collectImageFiles(rootDir) {
  const files = []
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile() && IMAGE_TYPES[extname(entry.name).toLowerCase()]) {
        files.push({
          full,
          rel: relative(rootDir, full).split(sep).join('/'),
        })
      }
    }
  }
  await walk(rootDir)
  return files.sort((a, b) => a.rel.localeCompare(b.rel))
}

async function buildJobs(options, repoRootReal) {
  const jobs = []
  const keys = new Set()
  function addJobs(files, keyFor) {
    for (const file of files) {
      const key = keyFor(file.rel)
      if (keys.has(key)) throw new Error(`Duplicate storage key planned: ${key}`)
      keys.add(key)
      jobs.push({
        key,
        full: file.full,
        contentType: IMAGE_TYPES[extname(file.full).toLowerCase()],
      })
    }
  }

  const sourceDir = await assertOutsideRepo(options.source, 'source-dir', repoRootReal)
  const sourceFiles = await collectImageFiles(sourceDir)
  if (sourceFiles.length === 0) throw new Error(`No image files found under ${sourceDir}`)
  addJobs(sourceFiles, (rel) => rel)

  if (options.thumbDir) {
    const thumbDir = await assertOutsideRepo(options.thumbDir, '--thumb-dir', repoRootReal)
    const thumbFiles = await collectImageFiles(thumbDir)
    if (thumbFiles.length === 0) throw new Error(`No image files found under ${thumbDir}`)
    addJobs(thumbFiles, (rel) => `thumbs/${rel}`)
  }

  for (const { width, dir } of options.widthDirs) {
    const widthDir = await assertOutsideRepo(dir, `--width ${width}`, repoRootReal)
    const widthFiles = await collectImageFiles(widthDir)
    if (widthFiles.length === 0) throw new Error(`No image files found under ${widthDir}`)
    addJobs(widthFiles, (rel) => `w${width}/${rel}`)
  }

  return jobs
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(`${usage()}\n`)
    return 0
  }
  if (!options.source) throw new Error(`Missing <source-dir>.\n\n${usage()}`)

  const repoRootReal = await realpath(REPO_ROOT).catch(() => REPO_ROOT)
  const jobs = await buildJobs(options, repoRootReal)

  const uploadUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUP_URL || '')
    .trim()
    .replace(/\/+$/, '')
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUP_SERVICE_ROLE_KEY || '').trim()

  if (!options.dryRun) {
    if (!uploadUrl) {
      throw new Error('Missing SUPABASE_URL (or NEXT_PUBLIC_SUP_URL).')
    }
    if (!serviceKey) {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY (or SUP_SERVICE_ROLE_KEY).')
    }
  }

  process.stdout.write(
    `Planned uploads: ${jobs.length} to bucket ${BUCKET} (cacheControl max-age=${options.cacheControl}, upsert=${options.upsert})\n`,
  )
  if (options.dryRun) {
    for (const job of jobs) {
      process.stdout.write(`  DRY-RUN ${job.key} (${job.contentType})\n`)
    }
    return 0
  }

  const supabase = createClient(uploadUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const bucket = supabase.storage.from(BUCKET)
  let uploaded = 0
  const failures = []

  for (const job of jobs) {
    try {
      const body = await readFile(job.full)
      const result = await bucket.upload(job.key, body, {
        contentType: job.contentType,
        cacheControl: options.cacheControl,
        upsert: options.upsert,
      })
      if (result.error) throw new Error(result.error.message)
      uploaded += 1
      process.stdout.write(`  OK ${job.key} (${body.byteLength} bytes)\n`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failures.push({ key: job.key, message })
      process.stderr.write(`  FAIL ${job.key}: ${message}\n`)
    }
  }

  process.stdout.write(`Uploaded ${uploaded}/${jobs.length} object(s).\n`)
  if (failures.length > 0) {
    process.stderr.write(
      `Failed ${failures.length} object(s). If objects already exist, re-run with --upsert to refresh cacheControl.\n`,
    )
    return 1
  }
  return 0
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
