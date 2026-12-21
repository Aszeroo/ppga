#!/usr/bin/env node
/**
 * PPGA production backup.
 *
 * The Supabase free plan does not include automated backups, so this script
 * takes a logical snapshot through the Management API and writes it to the
 * local backup directory (never into the repository, which is public).
 *
 * What it writes, per run:
 *   - every table in `public` as JSON (one file per table)
 *   - auth.users and auth.identities (login accounts; treat as sensitive)
 *   - supabase_migrations.schema_migrations (which migrations are applied)
 *   - manifest.json with row counts, byte sizes and SHA-256 checksums
 *
 * Credentials:
 *   SUPABASE_ACCESS_TOKEN or ~/.supabase/access-token
 *   project ref: first argument, then PPGA_PROJECT_REF, then the built-in
 *   fallback below (kept so the installed daily timer still runs). For release
 *   backups pass the ref confirmed in the dashboard explicitly (runbook 4.1);
 *   the fallback is not confirmation of the current project ref.
 *
 * Usage:
 *   node scripts/backup-production.mjs <project-ref>
 *   PPGA_PROJECT_REF=<project-ref> npm run backup
 *   npm run backup   # fallback ref; timer/legacy convenience only
 *
 * Environment:
 *   PPGA_BACKUP_DIR   default ~/ppga-backups/auto
 *   PPGA_BACKUP_KEEP  number of snapshots to keep, default 14
 */
import { createHash } from 'node:crypto'
import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DEFAULT_PROJECT_REF = 'ywbpefrcepgvkgchruhk'
const explicitProjectRef = process.argv[2] || process.env.PPGA_PROJECT_REF
const projectRef = explicitProjectRef || DEFAULT_PROJECT_REF
if (!explicitProjectRef) {
  console.warn(
    `No project ref given; using the built-in fallback ${DEFAULT_PROJECT_REF}. ` +
      'Confirm the project ref in the Supabase dashboard for release backups (runbook 4.1).',
  )
}
const backupRoot = process.env.PPGA_BACKUP_DIR || join(homedir(), 'ppga-backups', 'auto')
const keep = Math.max(1, Number.parseInt(process.env.PPGA_BACKUP_KEEP || '14', 10) || 14)

async function readAccessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN.trim()
  const tokenPath = join(homedir(), '.supabase', 'access-token')
  try {
    const token = (await readFile(tokenPath, 'utf8')).trim()
    if (token) return token
  } catch {
    // fall through to the actionable error below
  }
  throw new Error(
    'No Supabase access token. Set SUPABASE_ACCESS_TOKEN or run `npx supabase login` so ~/.supabase/access-token exists.',
  )
}

const token = await readAccessToken()

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`Management API ${res.status} for query: ${text.slice(0, 400)}`)
  }
  return text ? JSON.parse(text) : []
}

function quoteIdent(name) {
  return `"${String(name).replaceAll('"', '""')}"`
}

function sha256(content) {
  return createHash('sha256').update(content).digest('hex')
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
let outDir = join(backupRoot, stamp)
await mkdir(backupRoot, { recursive: true, mode: 0o700 })
await mkdir(outDir, { recursive: true, mode: 0o700 })

const manifest = {
  project_ref: projectRef,
  created_at: new Date().toISOString(),
  files: [],
  tables: {},
  auth: {},
  migrations: 0,
}

async function writeJsonFile(name, data) {
  const body = `${JSON.stringify(data, null, 2)}\n`
  const filePath = join(outDir, name)
  await writeFile(filePath, body, { mode: 0o600 })
  await chmod(filePath, 0o600)
  manifest.files.push({ name, bytes: Buffer.byteLength(body), sha256: sha256(body) })
}

console.log(`Backing up project ${projectRef} to ${outDir}`)

const tableRows = await query(
  "select tablename from pg_tables where schemaname = 'public' order by tablename",
)
const tables = tableRows.map((row) => row.tablename)

for (const table of tables) {
  const countRows = await query(`select count(*)::int as n from public.${quoteIdent(table)}`)
  const count = countRows[0]?.n ?? 0
  const rows = await query(
    `select coalesce(json_agg(t), '[]'::json) as rows from (select * from public.${quoteIdent(table)}) t`,
  )
  await writeJsonFile(`${table}.json`, rows[0]?.rows ?? [])
  manifest.tables[table] = count
  console.log(`  public.${table}: ${count} rows`)
}

try {
  const users = await query(
    "select coalesce(json_agg(t), '[]'::json) as rows from (select * from auth.users) t",
  )
  await writeJsonFile('auth_users.json', users[0]?.rows ?? [])
  manifest.auth.users = users[0]?.rows?.length ?? 0
  const identities = await query(
    "select coalesce(json_agg(t), '[]'::json) as rows from (select * from auth.identities) t",
  )
  await writeJsonFile('auth_identities.json', identities[0]?.rows ?? [])
  manifest.auth.identities = identities[0]?.rows?.length ?? 0
  console.log(`  auth.users: ${manifest.auth.users}, auth.identities: ${manifest.auth.identities}`)
} catch (error) {
  console.warn(`  auth schema skipped: ${error.message.slice(0, 160)}`)
  manifest.auth.skipped = String(error.message).slice(0, 200)
}

try {
  const migrations = await query(
    'select version, name from supabase_migrations.schema_migrations order by version',
  )
  await writeJsonFile('migrations.json', migrations)
  manifest.migrations = migrations.length
  console.log(`  schema_migrations: ${migrations.length}`)
} catch (error) {
  console.warn(`  migration history skipped: ${error.message.slice(0, 160)}`)
}

await writeJsonFile('manifest.json', manifest)
await chmod(outDir, 0o700)

// Retention: keep the newest N snapshots, remove older directories.
const entries = (await readdir(backupRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .reverse()
for (const old of entries.slice(keep)) {
  await rm(join(backupRoot, old), { recursive: true, force: true })
  console.log(`  removed old snapshot ${old}`)
}

const totalBytes = manifest.files.reduce((sum, file) => sum + file.bytes, 0)
console.log(
  `Backup complete: ${manifest.files.length} files, ${(totalBytes / 1024).toFixed(1)} KB, ${Object.keys(manifest.tables).length} tables, ${manifest.migrations} migrations.`,
)
