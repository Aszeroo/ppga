# Production test results: Thai-only prefixless Phase 2 release

Date: 2026-12-21. Target: `https://ppga.vercel.app`.
Plan: [`production-test-plan.md`](production-test-plan.md).
Phase 2 release: PR #160 squash-merged as `main@443a70f` (2026-12-21).

**Rollout status: Phase 2 is live.** Production runs `main@443a70f` with 53
applied migrations, head `20261224000100_badge_copy_cai.sql`. The rollout
followed `docs/operations/runbook.md` and
`docs/operations/release-checklist.md`; the recorded results are below.

## Superseded 2026-11-17 pass

The 2026-11-17 production pass tested a bilingual `/th` and `/en` contract with
a language selector and a different build (`main@f56d44b` at the time, with
later fixes through `main@ca0876d`). That result is historical only and does
not describe the current Thai-only, prefixless app. Its bilingual checklist and
locale-switching results are superseded by this plan.

## Phase 2 verification evidence (2026-12-21, local and CI)

These are pre-rollout results on the Phase 2 branch, not production results.

- **Unit and component tests:** 100 test files, 648 tests passing (includes QA
  round-2 fixes and the closeout seam/lint cleanup).
- **E2E:** Phase 2 re-run passed 34 tests, including
  `test/e2e/06-route-crawl.spec.ts` and `test/e2e/07-perf-budget.spec.ts`.
- **Seam suite and full test run:** the two stale seam files were repaired to
  match the current CAI seed and `npm run test:seam` now runs the full
  `test/seam` suite. On a freshly reset local database the complete
  `npx vitest run --maxWorkers=4` passes: **128 files, 820 passed, 2 skipped,
  0 failed**.
- **Production build:** build succeeded; output includes the static metadata
  routes `/icon.svg`, `/manifest.webmanifest`, `/robots.txt`, and
  `/sitemap.xml`.
- **CI:** PR #160 CI is green.
- **Content validation:** `scripts/validate-content.py --mode replay --strict`
  and `--mode live --strict` both exited 0 with 0 findings and 0 pending items.
- **Local runtime checks:** confirmed security headers, no `x-powered-by`,
  cross-site export request returns 403 on research/pdf/preview, `/course` makes
  no prefetch RSC request wave, and the 404 page is Thai. Round-2 checks also
  confirmed trailing-slash/case canonical 308s carry headers + `private, no-store`,
  `/API/*` non-canonical paths redirect to canonical API paths, Zod runs jitless
  under CSP (no `securitypolicyviolation`), and no `ENVIRONMENT_FALLBACK` log is
  emitted with `Asia/Bangkok` timezone configured.
- **Copy and routing foundation:** Thai-only single locale, prefixless public
  URLs, legacy `/th` and `/en` 307 redirects, full Thai copy cleanup in Phase 2
  commits (including the badge copy migration), and no language selector.
- **Slide gallery code checks:** gallery error/retry states, thumbnail retry
  handling, functional next/previous updates, and session position restore are
  covered by component tests. Production slide headers and transforms are
  operations state, not verified here.

## Production state observed before rollout (historical)

- **Production commit:** `main@d09f90b`.
- **Production migrations:** 52 applied. `20261224000100_badge_copy_cai.sql`
  is pending application during the Phase 2 rollout.
- **Phase 2 deployment:** none yet.
- **Slide delivery:** public `ppg-lesson-slides` bucket exists in production,
  but current objects serve `Cache-Control: private, no-cache` and the Supabase
  image transforms endpoint returns 403 (not enabled). Re-upload steps are in
  `docs/operations/runbook.md` section 5.3; slide alt text is still generic
  pending D7.
- **Exposure:** `/health` requires a session; `/api/health` is public; `/gallery`
  is still public pending D3.
- **Region:** expect `x-vercel-id` ending in `::iad1` on the Hobby plan;
  `preferredRegion = 'sin1'` is ignored. No region optimization is claimed
  while D6 is pending.

## Phase 2 production rollout results (2026-12-21)

- **Deployment:** PR #160 squash-merged as `main@443a70f`; Vercel production
  promoted and the new CSP header was observed on `https://ppga.vercel.app/login`
  within about 30 seconds. Owner authorized the backup/apply step and the
  merge/deploy step separately.
- **Pre-rollout backup:** `~/ppga-backups/auto/2026-12-21T06-45-10-621Z`
  (41 files including manifest, 37 tables, 52 migrations; directory mode 700,
  files mode 600; SHA-256 and byte sizes verified OK).
- **Automated probe:** `bash scripts/verify-production.sh ywbpefrcepgvkgchruhk`
  -> `Automated checks: all pass` (health payload/CSP/headers/no-store/no
  `x-powered-by`, anonymous and legacy redirects, static metadata, `/foo.txt`
  404, cross-site exports, protected-route redirects, Supabase DNS; the only
  warning is the expected `iad1` region notice).
- **Migration state:** 53 applied; head `20261224000100_badge_copy_cai.sql`;
  53/53 repository-versus-remote migration versions match. Badge Thai copy
  updated for the legacy keys while `badge_key`/`award_event`/XP semantics stay
  unchanged (19 keys / 19 rows / 6 award events). Applied via the Management API
  in one transaction with the `schema_migrations` history row (HTTP 201).
- **Security headers:** present on `/login`, `/api/health`, redirects, and
  middleware JSON responses: CSP with `frame-ancestors 'none'`, nosniff,
  X-Frame-Options DENY, Referrer-Policy, Permissions-Policy; no `x-powered-by`;
  `/api/health` has `Cache-Control: no-store`, authenticated API JSON has
  `private, no-store`.
- **Routing and guard probes:** anonymous `/` -> 307 `/login`; `/course`,
  `/teacher/attendance`, `/Admin/users`, `/health` -> 307 `/login`; legacy
  `/th/login` and `/en/login` -> 307 `/login`; `/th` and `/en` -> 307 `/`;
  `/API/health` -> 308 `/api/health` with security headers and `private, no-store`.
- **Static metadata and 404:** `/icon.svg`, `/robots.txt`, `/sitemap.xml`,
  `/manifest.webmanifest` return 200 with Thai-only prefixless content;
  `/foo.txt` returns 404 with the Thai `lang="th"` shell and
  `data-ppg-not-found`.
- **Export guard:** cross-site requests to `/api/export/research`,
  `/api/export/pdf`, and `/api/export/preview` return 403
  `origin_not_allowed` with `private, no-store` before auth/RPC; same-origin or
  headerless requests proceed to the normal auth gate.
- **Role doors:** anonymous protected routes redirect to `/login`; role doors
  (learner/teacher/admin) were verified in the local E2E/crawl suite. A signed-in
  production smoke (pre-test -> course -> lesson -> mission -> post-test) was not
  recorded in this automated pass and remains an owner-side checklist item.
- **Database invariants after deploy:** `64110001` total XP **2300** with
  `lesson_read_rows = 0`; profiles 1 admin / 29 learners / 3 teachers (33);
  attendance sessions 0 / records 0 / attendance XP 0; `ppg_health.ok = true`.
- **Slide delivery:** unchanged from before rollout: `ppg-lesson-slides` is
  public, objects still serve `Cache-Control: private, no-cache`, and Supabase
  image transforms return 403 (not enabled). Re-upload via
  `scripts/upload-lesson-slides.mjs` is pending; slide alt text is generic
  pending D7.
- **Region and TTFB:** `x-vercel-id: sin1::iad1` (Hobby ignores
  `preferredRegion = 'sin1'`); one `/login` probe at verification time measured
  TTFB about 0.42s. D6 remains pending and no region optimization is claimed;
  record a 3-run median in the owner-side checklist when D6 is decided.
- **Owner sign-off:** still pending in `docs/operations/decisions-signoff.md`;
  Vercel/Supabase dashboard log review and signed-in smoke remain owner-side
  checklist items.
