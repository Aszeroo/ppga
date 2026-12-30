# Release checklist (per remediation PR)

Use this template for every remediation PR that reaches production. Copy it
into the PR description or release note and fill each field. Do not mark a box
until the result is recorded.

## Release identity

| Field | Value |
|---|---|
| PR / issue | |
| Branch / commit | |
| Owner / preparer | |
| Target deploy date | |
| Production commit before | |
| Production migrations before | |
| Production commit after | |
| Production migrations after | |
| Backup snapshot path | |
| Snapshot manifest verified (mode 700/600, SHA-256) | |

## Scope and decisions

- What changes for users (Thai copy, routes, role doors, APIs, storage,
  performance):
- What changes in the database (migration filenames):
- What is explicitly out of scope:
- Decisions affected (D1-D9, see `docs/operations/decisions-signoff.md`):
- Owner approval required before rollout? (yes/no, decision IDs):
- Env variable names touched (names only, never values):

## Pre-merge verification

Run locally on the branch and record the result. Commands below are the
repo's documented gates.

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | |
| Lint | `npm run lint` | |
| Content validation (content migrations or copy changes) | `npm run validate:content -- --strict` (or `npm run validate:content -- --mode live --strict` with local Supabase) | |
| Production build | `npm run build` | |
| Unit and component tests | `npm run test` (or targeted Vitest run) | |
| Seam tests (local Supabase with `SUP_*` env) | `npm run test:seam` with a freshly reset local stack (full seam suite) | |
| E2E critical journey | `supabase start`, write local `.env.local`, `supabase db reset`, `npm run build`, `npx playwright test --reporter=line` | |
| Local runtime spot checks | security headers, no `x-powered-by`, cross-site export 403, no prefetch RSC wave on `/course`, Thai 404, `/api/health` | |
| Secret hygiene | `git status --short`; no `.env*` staged, no secret values in diff or logs | |

Known baseline note (2026-12-30, Phase 3 admin-preview rollout PR #162): full
`npx vitest run --maxWorkers=2` on a freshly reset local stack (58 migrations)
passes **162 files / 1154 tests with 2 skipped and 0 failed**; Playwright e2e
passes **37 tests** (including `/admin/arcade` anon redirect, role doors, and
the admin preview entry on `/arcade`); `validate-content.py --strict` passes
replay (3036 values) and live (2952 values) with the self-test OK; lint and
typecheck are clean; the production build succeeds; PR #162 CI is green.
Earlier baseline (2026-12-21, Phase 2 PR #160): 128 files / 820 tests passed
and 34 e2e passed. Record any new failure by file and test. Include build
output showing the static metadata routes (`/icon.svg`,
`/manifest.webmanifest`, `/robots.txt`, `/sitemap.xml`) when a release touches
them.

## Backup, migrations, and invariants

### Backup

- [ ] `PPGA_PROJECT_REF=<ref> npm run backup` or
      `node scripts/backup-production.mjs <ref>` completed with a ref confirmed
      in the dashboard or Vercel Production scope (plain `npm run backup` uses
      the script's built-in fallback ref and is not enough on its own)
- [ ] Snapshot path recorded above (outside repo, `~/ppga-backups/auto/<timestamp>/`)
- [ ] Directory mode `700`, files mode `600`
- [ ] `manifest.json` file sizes and SHA-256 verified; row counts and
      `migrations.json` count reviewed
- [ ] Restore drill current for the term (see `docs/operations/backup.md`)

### Migrations

| Version | Filename stem | History row inserted | Verified |
|---|---|---|---|
| | | | |
| | | | |

- [ ] Pre-apply count and head recorded (production before the 2026-12-30
      admin-preview rollout: 53 migrations, head
      `20261224000100_badge_copy_cai.sql`; after it: 58, head
      `20261229000100_arcade_admin_preview.sql`)
- [ ] Migration SQL applied through the Management API in one transaction,
      wrapped `BEGIN` ... `INSERT INTO supabase_migrations.schema_migrations
      (version, name)` ... `COMMIT` (strip a migration file's own outer
      `BEGIN;`/`COMMIT;` wrapper so the body and history row share one
      transaction)
- [ ] Post-apply count and head match the repo migration count (58 at repo head
      `20261229000100_arcade_admin_preview.sql` after the 2026-12-30 rollout)
- [ ] Database checks recorded (security-definer functions, dropped direct
      write policies, answer-key/reward grants, copy rows)

### Invariants before and after

Record exact values. Use the queries in `docs/operations/runbook.md` section
4.2.

| Invariant | Before | After | Match |
|---|---|---|---|
| Migration count/head | | | |
| `64110001` XP total (expect 2300) | | | |
| `64110001` `lesson_read` ledger rows | | | |
| Profile role counts (learner/teacher/admin) | | | |
| Attendance sessions / records / attendance XP | | | |
| `/api/health` status | | | |

## Deploy verification

- [ ] PR squash-merged to `main`
- [ ] Vercel production deployment Ready; promoted commit matches the PR
- [ ] `scripts/verify-production.sh <ref>` exits 0 (health, headers, anonymous
      `/` 307 to `/login`, legacy `/th` and `/en` 307 redirects to `/login` and
      `/`, metadata 200, `/foo.txt` 404, cross-site export 403, anonymous
      protected-route redirects, DNS, region/TTFB printout)
- [ ] `npx supabase migration list --linked` shows no drift
- [ ] Key routes checked: `/login`, `/`, `/course`, `/health` (signed in),
      `/api/health`, `/gallery` exposure per D3
- [ ] Role doors checked: learner, teacher, admin path rules and nav sets
- [ ] Static metadata/404 and security headers checked (public script plus
      authenticated page spot-check)
- [ ] Slide delivery checked if slides were re-uploaded
      (`node scripts/check-slide-delivery.mjs ...`)
- [ ] Vercel deployment/runtime logs reviewed; Supabase Auth/PostgREST/Storage
      logs reviewed; no unexpected error burst
- [ ] TTFB and `x-vercel-id` recorded (expect `iad1` on Hobby; no region
      optimization claimed while `iad1`, D6 pending)
- [ ] Results appended to `docs/testing/production-test-results.md`

## Rollback note

Fill this before rollout so a rollback is a copy-and-run step. See
`docs/operations/runbook.md` section 6.

```text
Rollback note
- PR / commit(s) rolled back:
- Previous production commit and Vercel deployment id:
- Migrations applied in this release (version, filename stem):
- Backup snapshot path:
- Snapshot manifest verified (permissions 700/600, SHA-256 match):
- Reason for rollback:
- Code rollback action (vercel rollback target or dashboard action):
- Database decision (leave applied schema/copy, or restore from snapshot with owner approval):
- Data or research impact:
- Post-rollback verification (scripts/verify-production.sh <ref>, /api/health, /login, role doors, invariants):
- Owner approval, name and time:
```

Rollback reminder: Vercel rollback does not touch the database. Applied
migrations and history rows stay; never delete migration history or hand-edit
remote schema to mimic a rollback.

## Owner sign-off

No release is approved until the owner records name, role, decision, and date.
Placeholders below are intentionally blank; never pre-fill an approval.

| Item | Owner name | Role | Decision | Date | Notes |
|---|---|---|---|---|---|
| Scope and decisions | | | pending | | |
| Backup and migration window | | | pending | | |
| Rollout / rollback readiness | | | pending | | |
| Post-deploy result | | | pending | | |
