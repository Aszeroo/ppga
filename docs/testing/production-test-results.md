# Production test results: Thai-only prefixless Phase 2 release

Date: 2026-12-21. Target: `https://ppga.vercel.app`.
Plan: [`production-test-plan.md`](production-test-plan.md).
Phase 2 branch baseline: `phase-2-integration` PR #160 (final head hash refreshed after round-2 fixes).

**Rollout status: Phase 2 is not deployed yet.** Production is still
`main@d09f90b` with 52 applied migrations, head
`20261223000200_lesson_read_completion_gate.sql`. The pending 53rd migration
`20261224000100_badge_copy_cai.sql` has not been applied in production.
Production results for the Phase 2 rollout are pending; record them below after
the `docs/operations/runbook.md` rollout sequence and
`docs/operations/release-checklist.md` are completed.

## Superseded 2026-11-17 pass

The 2026-11-17 production pass tested a bilingual `/th` and `/en` contract with
a language selector and a different build (`main@f56d44b` at the time, with
later fixes through `main@ca0876d`). That result is historical only and does
not describe the current Thai-only, prefixless app. Its bilingual checklist and
locale-switching results are superseded by this plan.

## Phase 2 verification evidence (2026-12-21, local and CI)

These are pre-rollout results on the Phase 2 branch, not production results.

- **Unit and component tests:** 100 test files, 648 tests passing (includes QA
  round-2 fixes).
- **E2E:** Phase 2 re-run passed 34 tests, including
  `test/e2e/06-route-crawl.spec.ts` and `test/e2e/07-perf-budget.spec.ts`.
- **Seam suite:** `npm run test:seam` has 162 pass and 2 skip; the full
  `vitest run` (`npm run test`) still has 6 known pre-existing stale seam
  failures (`test/seam/lessonSteps.test.ts` 5, `test/seam/archivedAccess.test.ts`
  1) and no new failures attributed to Phase 2.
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

## Production state observed before rollout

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

## Phase 2 production rollout results (fill after deploy)

Record deployment commit, timestamp, owner, backup snapshot path, and every
result. Do not copy cookies, tokens, or raw upstream error text.

- [ ] Automated probe: `scripts/verify-production.sh <ref>` result:
- [ ] Migration state: 53 applied, head `20261224000100_badge_copy_cai`; drift
      check result:
- [ ] Security headers on `/login` and `/api/health`:
- [ ] Anonymous `/` redirects 307 to `/login`; legacy `/th` and `/en` redirect
      307 to prefixless Thai routes (`/login` and `/`):
- [ ] Static metadata 200 and no `/th` or `/en` links; `/foo.txt` 404:
- [ ] Cross-site export 403 `origin_not_allowed`:
- [ ] Role doors (anonymous, learner, teacher, admin):
- [ ] XP invariant `64110001` = 2300; `lesson_read` rows unchanged:
- [ ] Profile role counts match preflight:
- [ ] Attendance baseline matches preflight:
- [ ] Key route smoke (learner pre-test to course, lesson, mission, post-test):
- [ ] Vercel and Supabase log review:
- [ ] Slide delivery check (or recorded current `private, no-cache` state):
- [ ] Region header and TTFB (date, 3-run median, expected `iad1`):
- [ ] Owner sign-off recorded in `docs/operations/decisions-signoff.md`:
