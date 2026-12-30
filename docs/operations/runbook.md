# PPGA operations runbook (hosted: Vercel + Supabase)

Scope: operating the hosted environment for the Thai-only PPGA course:
Vercel project, Supabase project, migrations, storage buckets, deploy and
rollback, post-deploy checks, and the recovery checklist. Local development is
covered in the README. This file assumes production credentials for the
owner-only actions.

**Secret rule (applies to every command below):** secret values never appear
in tickets, commits, logs, shell history, or chat output. Write variable names
and the non-secret project ref only. Set values through an interactive prompt
or a redirect from a file outside the repo (`vercel env add NAME production <
/tmp/value.txt`); never `echo <value> | vercel env add`.

## Current production baseline (2026-12-30)

| Item | State |
|---|---|
| Production URL | `https://ppga.vercel.app` |
| Production commit | `main@04221fb` |
| Production migrations | 58 applied, head `20261229000100_arcade_admin_preview.sql` |
| Repo migration head | 58 files, ending `20261229000100_arcade_admin_preview.sql` |
| Pending migration | None; the five Phase 3 migrations were applied and verified during the admin-preview rollout (2026-12-30) |
| Phase 2 status | **Live** at `main@443a70f` (PR #160 squash-merged 2026-12-21; pre-rollout backup `~/ppga-backups/auto/2026-12-21T06-45-10-621Z`; `verify-production.sh` all automated checks pass) |
| Phase 3 status | **Live (admin-only preview)** at `main@04221fb` (PR #162 squash-merged 2026-12-30; pre-rollout backup `~/ppga-backups/auto/2026-12-30T01-16-21-753Z`; 9 games / 54 items all `draft`; learners and teachers see no games; the owner tests via `/admin/arcade`, which writes no XP or attempts) |
| App shape | Thai-only, prefixless public URLs, V3 design, single `th` locale |
| Function region | `iad1` on the current Hobby plan; `preferredRegion = 'sin1'` is ignored (see D6 in `docs/operations/decisions-signoff.md`) |
| Supabase project ref | Read from the Vercel Production scope or the Supabase dashboard. A remembered ref is not authoritative; the ref from #48 did not resolve on 2026-10-19. |

## 1. Production inventory

| Item | Value |
|---|---|
| Vercel project | `ppga`, production alias `https://ppga.vercel.app` |
| Supabase project | Project ref from the dashboard or Vercel env; host `<ref>.supabase.co` |
| Repo to production flow | Squash-merge to `main` -> Vercel auto-build and promote -> run `scripts/verify-production.sh <ref>` |
| Request guard | `middleware.ts` (Next 16; Next 16 deprecates the `middleware` name in favour of `proxy.ts`, rename tracked as future work) |

### Required environment variable names

All values live on the Vercel **Production** scope (and Preview/Development
for branch deploys). Names only:

| Variable | Reaches browser? | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUP_URL` | yes | Bundled at build time; changing it requires a redeploy |
| `NEXT_PUBLIC_SUP_ANON_KEY` | yes | The only key allowed in the browser; bundled at build time |
| `SUP_URL` | no | Server-side health probe and service-role calls; snapshotted per deployment |
| `SUP_SERVICE_ROLE_KEY` | no | Server-side only; `lib/sup/server.ts` carries `import 'server-only'` |

Optional tuning names: auth throttle `PPGA_AUTH_HANDLE_MAX_ATTEMPTS`,
`PPGA_AUTH_IP_MAX_ATTEMPTS`, `PPGA_AUTH_WINDOW_SECONDS` (also listed in
`.env.example`), arcade check throttle `PPGA_GAME_CHECK_MAX_CHECKS` (default
60) and `PPGA_GAME_CHECK_WINDOW_SECONDS` (default 60), and
`PPGA_ALLOWED_ORIGINS` (comma-separated absolute origins; unset derives the
request's own origin). Rate-limit counters are in-process, so serverless
instances count separately.

`vercel env ls production` can hide per-scope rows; filter by scope before
concluding a variable is missing. Missing server variables make `/api/health`
answer `not-configured` and leave the shell with the build-time fallback.

## 2. Routing, language, and authority contract

### Thai-only prefixless routing

- The app has one locale: `th`. `lib/i18n/locales.ts` exports only `th`,
  `messages/` contains only `th.json`, and `<html lang="th">`.
- Public URLs carry no locale prefix: `/login`, `/course`, `/teacher/attendance`,
  `/admin/users`, `/health`, and the rest of the app routes.
- `middleware.ts` rewrites valid prefixless paths internally to the `/th` route
  segment so `app/[locale]` keeps rendering. Legacy `/th/...` and `/en/...`
  links redirect (307) to the same path without the prefix; `/th` and `/en`
  redirect to `/`.
- There is no language selector and no English route. Do not bring back a
  locale prefix or a second message bundle.
- Canonical paths are lowercase with collapsed slashes and no trailing slash;
  non-canonical paths get one 308 redirect to the canonical form.
- Public metadata assets (`/icon.svg`, `/robots.txt`, `/sitemap.xml`,
  `/manifest.webmanifest`, `/favicon.ico`, `/assets/...`) pass through
  middleware untouched. Unknown dotted paths such as `/foo.txt` are rewritten
  into the Thai route tree and return the 404 page.
- Anonymous `/` and protected routes redirect (307) to `/login` with
  `Cache-Control: private, no-store`. Protected routes include `/course`,
  `/teacher/attendance`, `/admin/users`, `/admin/audit`,
  `/admin/publication`, `/admin/provisioning`, `/admin/export`, `/health`,
  `/profile`, `/pre-test`, `/post-test`, `/survey`, and `/content`.
- `/gallery` is still public (not in the protected-route list). That exposure
  is pending owner decision D3; see `docs/operations/decisions-signoff.md`.

### Session, auth, and RLS authority

The database is authoritative. Middleware and layout gates are user
experience; RLS policies and security-definer RPC gates decide row access.

- `ppg_profiles.role` is the single role source of truth. `ppg_caller_role()`
  resolves the caller's profile role and returns `none` when the profile is
  missing, the session was revoked, or a subject-less token carries a
  non-service role. `ppg_session_revoked_at` is enforced in that check: a JWT
  with `iat <= session_revoked_at` is rejected, and the middleware clears all
  session and gate cookies on the next request.
- `ppg_session_state()` returns active session, role, `must_change_password`,
  `consent`, Pre-Test override, and Pre-Test submitted flags in one call.
  Middleware uses this DB state when the probe answers; cookies are only a
  transient-failure fallback.
- Role changes (`ppg_change_role`) update `auth.users.role` and metadata, bump
  `session_revoked_at`, delete GoTrue refresh tokens/sessions, refuse
  self-changes, and write one audit row. Staff password reset
  (`ppg_student_reset_sessions_and_audit`) also bumps `session_revoked_at`.
- Signup is disabled: no signup route, page, or API exists. Accounts are
  provisioned by staff. `ppg_profile_for_user()` ignores user-writable metadata
  flags and defaults `consent`, override, and `must_change_password` to false.
  A signup trigger hardens the profile row; it is not a registration feature.
- SEC-02 write lockdown: `ppg_profiles_update` was dropped, so no client role
  can UPDATE profiles directly. Legitimate writes go through security-definer
  RPCs (`ppg_set_consent`, `ppg_prettest_unlock_override`,
  `ppg_student_edit_with_audit`, `ppg_change_role`,
  `ppg_clear_must_change_password`) or the service role.
- SEC-03 research-integrity lockdown: learner INSERT on `ppg_audit_events` and
  direct INSERT/UPDATE policies on Pre-Test, Post-Test, retry-attempt, and
  Survey response rows were dropped. Autosave only through the security-definer
  upsert RPCs; submission only through scoring definer RPCs. No DELETE policy
  exists for these tables.
- Answer-key and reward lockdown: answer-key columns are revoked from client
  SELECT on `ppg_knowledge_mission_questions` and `ppg_self_check_questions`
  (safe display columns are granted). Execute on `ppg_grant_xp`,
  `ppg_grant_badge`, `ppg_grant_chapter_rewards`,
  `ppg_grant_final_test_reward`, and `ppg_practical_award_xp` is revoked from
  `anon`/`authenticated` and granted to `service_role` only.
- Legacy practical submissions are archived. Direct `ppg_submissions` insert
  policy is dropped, and the private storage policies use `ppg_caller_role()`
  with active learner checks.
- Role doors (as shipped in Phase 1; D4): `/admin/users`, `/admin/audit`, and
  `/admin/publication` are admin-only. `/admin/export` and
  `/admin/provisioning` are staff (`admin` or `teacher`). Every other `/admin`
  path fails closed as admin-only. Learner, teacher, and admin navigation sets
  come from `components/Nav.tsx`; hiding navigation is not a security boundary.
- `/health` requires a signed-in session and renders Thai status copy.
  `/api/health` stays public with a minimal JSON payload (`status`, `detail`)
  and `Cache-Control: no-store`, for `scripts/verify-production.sh`.

## 3. Health checks (run after every deploy)

The public read-only probe needs no credentials and prints no secrets:

```bash
scripts/verify-production.sh [supabase-project-ref]
```

The script checks `/api/health` (`status: ok`, `no-store`), security headers on
`/login` and `/api/health`, the V3 build markers, anonymous `/` and legacy
`/th` and `/en` redirects without following them (`/th/login` and `/en/login`
return 307 to `/login`; `/th` and `/en` return 307 to `/`; anonymous `/`
returns 307 to `/login`), static metadata routes (`/icon.svg`, `/robots.txt`,
`/sitemap.xml`, `/manifest.webmanifest`), `/foo.txt` 404, cross-site export
refusal (403 `origin_not_allowed`), anonymous redirects for `/course`,
`/teacher/attendance`, and `/Admin/users`, Supabase host DNS, and prints
`x-vercel-id` plus TTFB for `/login`. It warns (does not fail) when the
function region is `iad1`.

| `/api/health` response | Meaning | Action |
|---|---|---|
| `{"status":"ok","detail":"ok"}` | Data layer healthy | Continue with post-deploy checks |
| `{"status":"not-configured",...}` | `SUP_URL`/`SUP_SERVICE_ROLE_KEY` missing on Production scope | Re-set section 1 and redeploy |
| `{"status":"error","detail":"fetch failed"}` | Supabase host unreachable (DNS, paused, deleted, or stale ref) | Section 8.1 |
| `{"status":"error","detail":"no rows"}` | `ppg_health` has no row; baseline migration missing or altered | Section 4 |
| Any other error payload | Upstream error sanitized to `database_unreachable` | Check Supabase logs and section 8 |

Manual equivalents:

```bash
curl -sS -D - https://ppga.vercel.app/api/health
curl -sS -D - -o /dev/null https://ppga.vercel.app/login
```

Then eyeball signed-in pages after a deployment:

- `/login`: Thai title screen, styled V3 shell, no raw message keys.
- `/` and `/course` as a learner: styled dashboard and course map; no prefetch
  wave of RSC requests.
- `/health` as a signed-in user: Thai status pill, no raw `ok`/`true`.
- If build generation is in doubt, V3 pages reference `ppg-` design classes
  and the `press_start_2p`/`noto_sans_thai` font modules; `ta16bit`/`mitr`
  markers mean an old pre-V3 build is still promoted.

## 4. Supabase migrations and the mandatory production change sequence

### Migration count and head

- Repository head: **58** files under `supabase/migrations/`, starting at
  `20260925000000_health_table.sql` and ending at
  `20261229000100_arcade_admin_preview.sql`.
- Production today (`main@04221fb`): **58** applied migrations, ending at
  `20261229000100_arcade_admin_preview.sql` (the five Phase 3 migrations were
  applied and verified 2026-12-30 during the admin-preview rollout;
  58/58 repo-versus-remote versions match).
- Applied migrations are immutable (ADR-0003); content or copy corrections are
  new migrations, not edits to old files or hand-edits in the SQL console.

### Mandatory sequence for every production change

1. Run a fresh backup and verify it.
2. Capture preflight invariants.
3. Apply the migration SQL through the Management API in one transaction,
   including its `schema_migrations` row.
4. Verify migration count, history row, and database function checks.
5. Squash-merge the PR to `main`, wait for the Vercel production deployment,
   then run `scripts/verify-production.sh <ref>`.
6. Complete the post-deploy checks in section 7 and record results.

### 4.1 Pre-change backup

Run from the repo root. Confirm the project ref in the Supabase dashboard or
Vercel Production scope first; never trust a remembered ref (section 1):

```bash
node scripts/backup-production.mjs <project-ref>
# or:
PPGA_PROJECT_REF=<project-ref> npm run backup
```

The script keeps a built-in fallback ref so the installed daily timer keeps
working, and plain `npm run backup` uses it. For a release backup, pass the
confirmed ref explicitly; the fallback is not a substitute for checking the
dashboard.

The snapshot is written outside the repo, to
`~/ppga-backups/auto/<timestamp>/`. The directory is mode `700`; each file is
mode `600`. `manifest.json` records table row counts, byte sizes, and SHA-256
checksums; `migrations.json` records applied history. Details and restore
steps are in [`backup.md`](backup.md). Do one restore drill per term on a local
Supabase stack, never against production.

Record the snapshot path in the release note and verify it before changing
production:

```bash
snap=~/ppga-backups/auto/<timestamp>

# Directory 700, files 600
stat -c '%a %n' "$snap"                          # expect 700
find "$snap" -maxdepth 1 -type f -exec stat -c '%a %n' {} + | sort  # expect 600

# Row counts, migration count, sizes, and SHA-256 checksums
python3 - "$snap" <<'PY'
import hashlib, json, pathlib, sys
snap = pathlib.Path(sys.argv[1])
manifest = json.loads((snap / "manifest.json").read_text())
bad = []
for entry in manifest["files"]:
    path = snap / entry["name"]
    if not path.is_file():
        bad.append(f"{entry['name']}: missing")
        continue
    if path.stat().st_size != entry["bytes"]:
        bad.append(f"{entry['name']}: size mismatch")
    if hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
        bad.append(f"{entry['name']}: sha256 mismatch")
print("snapshot OK" if not bad else "\n".join(bad))
raise SystemExit(1 if bad else 0)
PY
```

Also inspect `manifest.json` for the expected table counts and
`migrations.json` for the current migration count (52 before the Phase 2
rollout, 53 before the Phase 3 admin-preview rollout, 58 after it).

### 4.2 Preflight invariants

Run these read-only queries in the Supabase SQL editor or through the
Management API `/database/query` endpoint. Record the before values in the PR
or release note; section 7 compares after deploy.

```sql
-- Migration count and head (expect 58 after the 2026-12-30 Phase 3
-- admin-preview rollout; head 20261229000100_arcade_admin_preview).
select count(*) as migrations from supabase_migrations.schema_migrations;
select version, name from supabase_migrations.schema_migrations
 order by version desc limit 3;

-- Data layer baseline.
select ok from public.ppg_health limit 1;

-- XP invariant: seeded completed learner 64110001 stays at 2300 total XP.
-- Record lesson_read_rows so the post-deploy comparison proves no retroactive
-- reading-claim backfill.
select p.student_id,
       coalesce(sum(x.amount), 0) as xp_total,
       count(*) filter (where x.event_type = 'lesson_read') as lesson_read_rows
  from public.ppg_profiles p
  left join public.ppg_xp_ledger x on x.learner_id = p.id
 where p.student_id = '64110001'
 group by p.student_id;

-- Profile role counts: record all rows; compare post-deploy.
select role::text, count(*) as profiles
  from public.ppg_profiles
 group by role::text
 order by role::text;

-- Attendance baseline: sessions, records, and attendance XP ledger total.
select
  (select count(*) from public.ppg_attendance_sessions) as sessions,
  (select count(*) from public.ppg_attendance_records) as records,
  (select coalesce(sum(amount), 0) from public.ppg_xp_ledger
    where event_type in ('attendance_present', 'attendance_early',
                         'behavior_award', 'early_submission')) as attendance_xp;
```

### 4.3 Apply migration SQL via the Management API

The pending badge migration contains plain `UPDATE` statements and has no
`BEGIN`/`COMMIT` of its own. Confirm that before wrapping:

```bash
grep -niE '^[[:space:]]*(begin|commit);' \
  supabase/migrations/20261224000100_badge_copy_cai.sql
# expect no output
```

Wrap the file contents and its history insert in one transaction. `version` is
the leading timestamp; `name` is the filename stem without `.sql` (matching
existing rows in `schema_migrations` and `migrations.json`):

```sql
begin;
-- paste the full contents of supabase/migrations/20261224000100_badge_copy_cai.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261224000100', '20261224000100_badge_copy_cai');
commit;
```

Send that combined SQL as one query to the same endpoint
`scripts/backup-production.mjs` uses:
`POST https://api.supabase.com/v1/projects/<ref>/database/query` with header
`Authorization: Bearer <token>` and body `{"query": "<combined SQL>"}`. The
token comes from `SUPABASE_ACCESS_TOKEN` or `~/.supabase/access-token`; never
print it.

```bash
REF=<project-ref>
MIGRATION_FILE=supabase/migrations/20261224000100_badge_copy_cai.sql
VERSION=20261224000100
NAME=20261224000100_badge_copy_cai

python3 - "$REF" "$MIGRATION_FILE" "$VERSION" "$NAME" <<'PY'
import json, os, pathlib, sys, urllib.request
ref, path, version, name = sys.argv[1:5]
body = pathlib.Path(path).read_text()
sql = (
    "begin;\n" + body +
    "\ninsert into supabase_migrations.schema_migrations (version, name) "
    f"values ('{version}', '{name}');\ncommit;\n"
)
token = os.environ.get("SUPABASE_ACCESS_TOKEN")
if not token:
    token = pathlib.Path.home().joinpath(".supabase", "access-token").read_text().strip()
req = urllib.request.Request(
    f"https://api.supabase.com/v1/projects/{ref}/database/query",
    data=json.dumps({"query": sql}).encode(),
    headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(req) as res:
    print(res.status)
    print(res.read().decode()[:500])
PY
```

If a future migration file already contains its own `BEGIN`/`COMMIT`, do not
nest a second transaction around it; apply its statements and the history
insert in a single transaction instead. Never hand-edit remote schema outside
the migration path.

### 4.4 Verify migration count and database checks

```sql
-- Expect 58 after the 2026-12-30 admin-preview rollout; head is 20261229000100_arcade_admin_preview.
select count(*) as migrations from supabase_migrations.schema_migrations;
select version, name from supabase_migrations.schema_migrations
 order by version desc limit 3;

-- Phase 0/1/2 functions exist and are security definer.
select p.proname, p.prosecdef
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('ppg_caller_role', 'ppg_session_state',
                     'ppg_mark_lesson_read', 'ppg_save_attendance')
 order by p.proname;

-- SEC-02: direct profile update policy stays dropped.
select count(*) as profiles_update_policy
  from pg_policies
 where schemaname = 'public'
   and tablename = 'ppg_profiles'
   and policyname = 'ppg_profiles_update'; -- expect 0

-- Reward helpers stay service-role only (expect false, false).
select has_function_privilege('anon',
         'public.ppg_grant_xp(uuid,text,text,integer)', 'execute') as anon_grant,
       has_function_privilege('authenticated',
         'public.ppg_grant_xp(uuid,text,text,integer)', 'execute') as authenticated_grant;

-- Badge copy landed (compare the text with the migration file).
select badge_key, label_th, award_rule_th
  from public.ppg_badge_types
 where badge_key in ('module_01_mission', 'final_boss', 'course_complete')
 order by badge_key;
```

If the remote history diverged, `npx supabase migration list --linked` shows
`!=` or missing rows. Review with `npx supabase db push --dry-run` before any
push; never replay blindly over production.

### 4.5 Merge, deploy, verify

1. Squash-merge the PR to `main`.
2. Wait for the Vercel production deployment to reach Ready and confirm the
   promoted commit.
3. Run `scripts/verify-production.sh <ref>` and keep its output in the release
   note (no secrets are printed).
4. Run the owner-only checks in section 7.

## 5. Storage buckets and slide gallery operations

Hosted storage has two buckets with different exposure. Verify both:

```sql
select id, public from storage.buckets
 where id in ('ppg-submissions', 'ppg-lesson-slides')
 order by id;
-- expect ppg-lesson-slides public = true, ppg-submissions public = false
```

### 5.1 `ppg-submissions` (private, legacy)

The private bucket serves the archived practical-mission model (ADR-0005).
No active learner flow uploads here and no practical entry point appears in
the learner or teacher journey. Object paths use
`submissions/{learnerId}/{missionId}/{submissionId}`; uploads/deletes are
append-only by policy and reads go through short-lived signed URLs.

Provisioning: `20260926001000_practical_missions_submissions.sql` creates the
bucket idempotently and the storage RLS policies; `supabase/seed.sql` creates
it for local `db reset`. Phase 0 QA (`20261222000200_phase0_qa_hardening.sql`)
drops the direct `ppg_submissions` insert policy and rewrites the storage
policies with `ppg_caller_role()`. Verify:

```sql
select id, public from storage.buckets where id = 'ppg-submissions';
-- expect exactly one row, public = false

select policyname from pg_policies
 where schemaname = 'storage' and tablename = 'objects'
   and policyname like 'ppg_submissions%'
 order by policyname;
-- expect ppg_submissions_owner_delete_denied, ppg_submissions_read,
-- ppg_submissions_write_own_prefix
```

### 5.2 `ppg-lesson-slides` (public)

The public `ppg-lesson-slides` bucket exists in production. Chapter slide
images are exported WebP files uploaded out-of-band, not by a migration and
not by `supabase/seed.sql`. Migrations only seed the catalog:
`ppg_lesson_slides` (chapters 1-3 in `20261120000100_lesson_slide_galleries.sql`,
chapters 4-9 in `20261220000200_lesson_slide_galleries_ch04_09.sql`) plus the
authenticated read policy. `SlideGallery` builds public object URLs as
`<NEXT_PUBLIC_SUP_URL>/storage/v1/object/public/ppg-lesson-slides/<storage_path>`.

Known production state: existing objects serve `Cache-Control: private,
no-cache`, and the Supabase image transforms endpoint returns 403 (not
enabled). Re-uploading with the script below sets a long cache header on the
objects; image transforms remain unavailable, so do not build UI or checks
that depend on them.

Local `supabase db reset` seeds the slide catalog rows in `ppg_lesson_slides`
but creates only the private `ppg-submissions` bucket, not the public
`ppg-lesson-slides` bucket or its objects; the public slide bucket and files
are hosted out-of-band. With catalog rows present, a missing local bucket or
objects make the gallery images fail and show the gallery load error with a
retry action. The empty state appears only when a chapter has no catalog rows,
and the configuration error appears only when `NEXT_PUBLIC_SUP_URL` is unset.
Local seed accounts are `admin`, `teacher`, `64110003`, `64110001`, and
`64110002` (`ploenta` is not seeded locally).

### 5.3 Re-upload slides and check delivery

Source files must live outside the repo. The upload script refuses any path
inside the repo, including the owner content folder, and never edits it. Use a
copy outside the repo as `<source-dir>`; layout mirrors `storage_path`
(`<source-dir>/chapter-01/01.webp` uploads to `chapter-01/01.webp`).

```bash
# 1) Plan only: no network calls, no credentials needed.
node --env-file=.env.local scripts/upload-lesson-slides.mjs <source-dir> --dry-run

# 2) Overwrite existing objects to refresh cacheControl (default max-age 31536000).
node --env-file=.env.local scripts/upload-lesson-slides.mjs <source-dir> --upsert

# 3) Verify public delivery with HEAD requests (no credentials; pass storage paths).
NEXT_PUBLIC_SUP_URL=https://<ref>.supabase.co \
  node scripts/check-slide-delivery.mjs chapter-01/01.webp chapter-01/02.webp
```

The script reads service credentials from `SUPABASE_URL` (or
`NEXT_PUBLIC_SUP_URL`) and `SUPABASE_SERVICE_ROLE_KEY` (or
`SUP_SERVICE_ROLE_KEY`). `.env.local` stays uncommitted. `check-slide-delivery`
passes only when each object answers HTTP 200 with an `image/*` content type
and a `cache-control` max-age of at least 30 days. Before re-upload, the known
`private, no-cache` headers fail this check.

Slide alt text is still generic (`alt_th`/`alt_en` describe chapter and slide
number only). Meaningful alt text is pending owner content sign-off (D7).
`/gallery` remains public pending D3.

## 6. Deploy, rollback, and region reality

- **Normal deploy:** squash-merge to `main`; Vercel builds and promotes to
  `ppga.vercel.app`. From a checkout: `vercel deploy --prod` (token
  interactive or `VERCEL_TOKEN`, never committed).
- **Redeploy without new code:** `vercel redeploy <full-deployment-id>` after
  an env change (`NEXT_PUBLIC_*` bake at build time; server values snapshot per
  deployment). Use the full id from `vercel ls` or the dashboard.
- **Rollback:** `vercel rollback` or `vercel rollback <deployment-url>` switches
  the production alias to the previous deployment; the dashboard deployment
  list has the same action. Rollback does not touch the database. Applied
  migrations and their history rows stay in place; verify health and the
  post-deploy checks after rolling back, and confirm old code tolerates the
  applied schema/copy.

### Rollback note template

Copy this into the PR or release note when rolling back:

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

### D6 region reality

`preferredRegion = 'sin1'` is set in `app/layout.tsx` and
`app/api/health/route.ts`. The Vercel project is on the Hobby plan, which
ignores `preferredRegion`; functions run in `iad1`. Expect `x-vercel-id` to end
in `::iad1` (for example `sin1::iad1`). Read-only probe:

```bash
curl -sS -D - -o /dev/null \
  -w 'TTFB=%{time_starttransfer}s TOTAL=%{time_total}s\n' \
  https://ppga.vercel.app/login \
  | grep -iE '^(x-vercel-id:|cache-control:|TTFB=)'
```

Record the header and TTFB with the date in the release note. Do not claim
region optimization while the value is `iad1`. Changing the plan or accepting
`iad1` latency is owner decision D6 (pending).

## 7. Post-deploy checks

Run after every production deployment. Record pass/fail with the deployment
commit and timestamp in the release note; update
`docs/testing/production-test-results.md`.

1. **Automated public probe:** `scripts/verify-production.sh <ref>` exits 0.
2. **Migration state:** `npx supabase migration list --linked` shows all repo
   migrations applied with no drift; after the 2026-12-30 admin-preview rollout
   expect 58 and history head `20261229000100_arcade_admin_preview`. Re-run the
   section 4.4 checks.
3. **Key routes:** `/login` renders in Thai; `/` redirects anonymous callers to
   `/login`; `/api/health` returns `status: ok` with `no-store`; signed-in
   learner reaches `/` and `/course`; `/health` requires a session and renders
   Thai status; `/gallery` is still public until D3 is decided.
   Phase 3 admin preview: `/arcade`, `/admin/arcade`, and
   `/admin/arcade/<gameKey>` redirect anonymous callers to `/login`;
   `/api/admin/arcade/check` and `/api/admin/arcade/submit` return 401
   anonymously and 403 `origin_not_allowed` for foreign origins. Only an
   admin sees the preview entry and can call `ppg_game_admin_*`; preview runs
   write no `ppg_game_attempts` or `ppg_xp_ledger` rows; all nine games stay
   `draft` until a separate owner-approved publish step.
4. **Security headers:** `/login` and `/api/health` carry CSP with
   `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`,
   `X-Frame-Options: DENY`, `Referrer-Policy:
   strict-origin-when-cross-origin`, `Permissions-Policy`, and no
   `x-powered-by`. The script checks these; spot-check an authenticated page
   in browser devtools without pasting cookies or headers containing secrets
   into tickets.
5. **Role doors:** anonymous `/course`, `/teacher/attendance`, and
   `/Admin/users` redirect to `/login`. A learner hitting `/admin/*` is
   redirected to `/`; a teacher cannot open `/admin/users`, `/admin/audit`, or
   `/admin/publication` but can reach `/admin/export` and
   `/admin/provisioning`; an admin can reach all admin surfaces. Learner,
   teacher, and admin nav item sets match the shipped Phase 1 sets.
6. **Static metadata and 404:** `/icon.svg`, `/robots.txt`, `/sitemap.xml`,
   and `/manifest.webmanifest` return 200; robots and sitemap contain no `/th`
   or `/en` links; `/foo.txt` returns 404 with the Thai not-found page.
   Cross-site export requests (`Sec-Fetch-Site: cross-site` to
   `/api/export/research?format=csv` and `/api/export/pdf`) return 403
   `origin_not_allowed`.
7. **XP invariant:** re-run the `64110001` query from section 4.2; expect
   `xp_total = 2300` and no new `lesson_read` rows for the completed learner.
8. **Profile role counts and attendance baseline:** re-run the two queries from
   section 4.2 and compare with preflight. Role counts must not change because
   of a release. Attendance sessions, records, and attendance XP ledger total
   must equal the preflight baseline unless the release explicitly changed
   attendance data (it should not).
9. **Slide delivery:** if slide objects were re-uploaded, run
   `node scripts/check-slide-delivery.mjs <base-url> <storage/path>...` and
   confirm long cache headers. Otherwise record that production objects still
   serve `private, no-cache` and image transforms are 403.
10. **Vercel and Supabase logs:** review the Vercel deployment/build log and
    runtime logs for function errors, plus Supabase Auth, PostgREST, and
    Storage logs for unexpected 4xx/5xx bursts or denied-write attempts.
    Expected auth throttle responses (`429`) only appear after repeated failed
    sign-ins. Never copy tokens, cookies, or raw SQL errors into tickets.

## 8. Known failure modes

### 8.1 Supabase host unreachable: paused vs deleted vs stale ref

`/api/health` answers `{"status":"error","detail":"fetch failed"}` while the
four variables are set. Probe DNS read-only:

```bash
getent hosts <ref>.supabase.co
curl -sS "https://dns.google/resolve?name=<ref>.supabase.co&type=A" | head -c 400
```

NXDOMAIN (`Status: 3`) while `supabase.co` resolves means the subdomain is
gone: deleted/purged project, renamed project (new ref), or stale `SUP_URL`.
DNS is only a heuristic; the Supabase dashboard is authoritative. If the
dashboard shows `Paused`, restore it and re-run section 3. If the project was
deleted, create a new project, apply all migrations in order (section 4), seed
content, recreate both storage buckets and upload slides (section 5), re-point
all four variables, and redeploy. Data loss from a purged project is a
separate owner decision; backups must be restored from a verified snapshot
(see [`backup.md`](backup.md)).

### 8.2 "Resource provisioning failed" (no build log, `builds: []`)

A Vercel platform-side failure, not a code failure. Diagnose by redeploying the
last known-good deployment (section 6). If a known-good commit fails the same
way, wait and retry; only touch code when the failure follows a specific
commit. `status.vercel.com` can be all-green while a project is capacity
constrained.

### 8.3 Raw unstyled HTML or build-time env fallback

The promoted build predates the Production env variables (`NEXT_PUBLIC_*` bake
at build time). Re-set variables (section 1), then redeploy; an env push alone
is not enough.

### 8.4 Storage buckets missing on hosted environments

`supabase/seed.sql` provisions only the private `ppg-submissions` bucket for
local `db reset`. Hosted `ppg-submissions` relies on the migration insert.
`ppg-lesson-slides` is created out-of-band in the Supabase dashboard, and its
files are uploaded out-of-band with `scripts/upload-lesson-slides.mjs`.
Missing slide objects surface as gallery error/retry states, not missing
catalog rows.

## 9. Recovery checklist (owner credentials required)

Use this after a project restore, a region/host migration, or a major
incident. Ordered steps with expected results:

1. Supabase dashboard: confirm the production project state (paused, new ref,
   or deleted) and decide the path in section 8.1. Record the project ref.
2. `vercel env ls production`: all four required names present (names only,
   never values). Re-set values from the dashboard per section 1 if the ref
   changed; all four values change with the ref.
3. `npx supabase link --project-ref <ref>`, then
   `npx supabase migration list --linked`: all repo migrations applied, no
   drift. Apply missing migrations through the section 4 sequence, starting
   with a fresh backup if production is reachable.
4. SQL editor: `select ok from ppg_health limit 1;` returns one row. If the
   project was recreated, re-seed content from migrations and perform a restore
   from the latest verified snapshot when needed.
5. Buckets and policies check (section 5): `ppg-submissions` private, bucket
   policies present; `ppg-lesson-slides` public with objects uploaded.
6. `vercel redeploy <full-deployment-id>` if env values changed (section 6).
7. `scripts/verify-production.sh <ref>` passes; confirm legacy `/th` and `/en`
   redirects return 307 to `/login` or `/`, anonymous `/` returns 307 to
   `/login`, and security headers are present.
8. Signed-in smoke check: learner reaches the chapter loop (pre-test, course,
   lesson, mission, post-test); staff role doors behave as in section 7.
9. Re-check `64110001` XP invariant, profile role counts, and attendance
   baseline against the latest backup/expected values.
10. Update this runbook's baseline table when the ref or production commit is
    reconfirmed. Record statuses only, never secret values, on the relevant
    issue or release note.
