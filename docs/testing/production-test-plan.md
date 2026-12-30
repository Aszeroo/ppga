# Production test plan: Thai-only prefixless Phase 2 release

Date: 2026-12-21. Target: `https://ppga.vercel.app`.
Status: Phase 2 is **live** on `main@443a70f` with 53 applied migrations
(rolled out 2026-12-21; PR #160 merged). Phase 3 Learning Arcade was deployed
on 2026-12-30 as an admin-only preview on `main@04221fb` (58 migrations; all
nine games remain `draft` and invisible to learners/teachers); its rollout
results are in the final section of
`docs/testing/production-test-results.md`. This document was the Phase 2
pre-rollout test plan; recorded local, CI, and production rollout results are
in `docs/testing/production-test-results.md`. This plan replaces the 2026-11-17
bilingual plan for the current Thai-only, prefixless contract.

Test accounts: local/e2e seeds and production owner accounts. Local seeds are
`admin`, `teacher`, `64110003`, `64110001`, and `64110002` (`ploenta` exists
only in the hosted roster). Seeded learner `64110001` is completed (XP
invariant 2300); `64110002` is fresh; seeded teacher/admin accounts cover staff
surfaces. Use test data only.

## 1. Goals

1. Verify the Thai-only prefixless routing contract: one `th` locale, no
   `/th` or `/en` public links, legacy prefixes redirect, no language selector.
2. Verify Phase 2 security and API hardening: security headers and CSP,
   `private, no-store` authenticated APIs, sanitized error tokens, cross-site
   export refusal, and role doors.
3. Verify static metadata and failure states: real icon, robots, sitemap,
   manifest, and Thai 404 for unknown or dotted paths.
4. Verify the learning loop and research invariants still hold after the
   Phase 2 performance, copy, and slide-gallery changes.
5. Record warm TTFB with `x-vercel-id`. Expect `iad1` on the current Hobby
   plan; region optimization is not claimed while D6 is pending.

## 2. Baseline and environment

| Item | Value |
|---|---|
| Production before rollout | `main@d09f90b`, 52 migrations, head `20261223000200_lesson_read_completion_gate.sql` |
| Production after Phase 2 rollout | `main@443a70f`, 53 migrations, head `20261224000100_badge_copy_cai.sql` |
| Phase 2 branch | PR #160 merged as `main@443a70f` (QA round 2 passed, CI green) |
| Pending production migration | None (`20261224000100_badge_copy_cai.sql` applied and verified in the rollout) |
| Production locale | Single Thai locale; public URLs prefixless |
| Previous 2026-11-17 pass | Bilingual `/th` and `/en` contract; superseded and not comparable to this release |
| Region observation | Expected `x-vercel-id` ending in `::iad1`; `preferredRegion = 'sin1'` ignored on Hobby |

No new production TTFB figures are claimed in this plan. Record three warm
runs per checked page at rollout, using the read-only command in
`docs/operations/runbook.md` section 6, together with the date and
`x-vercel-id`.

## 3. Performance budgets (warm production, 3 runs, median)

Carried forward from the previous plan as targets. A page fails if it exceeds
the target on two of three runs.

| Surface | Target TTFB | Target total |
|---|---|---|
| `/api/health` | <= 0.6s | <= 0.8s |
| Login (public) | <= 0.8s | <= 1.2s |
| Dashboard | <= 1.2s | <= 2.0s |
| Course / chapter overview | <= 1.0s | <= 1.8s |
| Chapter test / lesson | <= 1.2s | <= 2.2s |
| Final Test / survey | <= 1.2s | <= 2.2s |

Also check that `/course` does not fire a dynamic RSC prefetch wave and that
login/client payloads did not grow from the Phase 2 changes.

## 4. Feature matrix

### 4.1 Public, routing, and build

- [ ] `/api/health` returns `{"status":"ok",...}` with `Cache-Control:
      no-store`.
- [ ] Anonymous `/`, `/course`, `/teacher/attendance`, and `/Admin/users`
      redirect (307) to `/login`.
- [ ] Legacy `/th/login`, `/en/login`, `/th`, and `/en` redirect to the
      prefixless Thai routes; no public `/th` or `/en` links remain.
- [ ] Login page renders Thai only; `<html lang="th">`; no language selector.
- [ ] `/login` and `/api/health` carry CSP with `frame-ancestors 'none'`,
      `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
      `Referrer-Policy: strict-origin-when-cross-origin`,
      `Permissions-Policy`, and no `x-powered-by`.
- [ ] `/icon.svg`, `/robots.txt`, `/sitemap.xml`, and `/manifest.webmanifest`
      return 200; robots and sitemap contain no `/th` or `/en` links; manifest
      is Thai (`lang: th`).
- [ ] `/foo.txt` and unknown routes return 404 with the Thai not-found page,
      not the app shell and not a stack trace.
- [ ] Static assets and fonts load (no 404/500).

### 4.2 Auth and security

- [ ] Valid learner, teacher, and admin login; invalid login rejected without
      account enumeration.
- [ ] Session survives refresh and navigation; logout revokes and returns to
      `/login`; revoked session (role change or password reset) is cleared on
      the next request.
- [ ] 6 rapid failed logins return `429` with `Retry-After`; a correct login
      after the window works.
- [ ] Mutating request with a foreign `Origin` returns `403
      origin_not_allowed`; same-origin works.
- [ ] Audit exports `GET /api/export/research?format=csv` and
      `/api/export/pdf` with `Sec-Fetch-Site: cross-site` return `403
      origin_not_allowed`; same-origin download still streams.
- [ ] Authenticated API JSON carries `Cache-Control: private, no-store`;
      validation errors return 400 with safe tokens and no raw Zod/SQL text.
- [ ] Learner cannot read another learner's attempts or submissions; direct
      profile and research-table writes are denied by RLS.
- [ ] Answer-key columns are not selectable by a client; reward helper RPCs
      are not executable by `anon` or `authenticated`.

### 4.3 Gates and global instruments

- [ ] Fresh learner without consent sees the consent explanation and no
      course.
- [ ] Admin can set consent; an audit event is written.
- [ ] Consent plus unsubmitted learner reaches only the Pre-Test.
- [ ] Global 50-item Pre-Test renders 50 items in Thai, submits once, stores
      version/language/score, and lands on `/course` (not raw JSON).
- [ ] Second Pre-Test submit is rejected.
- [ ] After submit, the course map opens; content stays unreadable before
      submit.

### 4.4 Course and chapter loop

- [ ] Course map lists chapters 01-09 in order; chapter progression follows
      cleared chapters.
- [ ] Chapter Pre-Test: 10 items, one attempt; lesson player navigates steps,
      updates progress, moves focus, and mini-checks never gate or award XP.
- [ ] Knowledge Mission: pass/fail, feedback, XP once, retry allowed.
- [ ] Chapter Post-Test: failing score keeps the next chapter locked; passing
      score (70% or higher) unlocks it; XP and badges award once.
- [ ] Legacy archived module, lesson, practical, and review URLs show the
      Thai unavailable state; no practical/upload/review entry point appears
      in the learner or teacher journey.
- [ ] Slide gallery: images load from the public bucket, failed images show a
      retry state, rapid next/previous clicks advance correctly, and reload
      restores the slide position.

### 4.5 Final instruments and research

- [ ] Final Test unlocks only after nine chapters are cleared.
- [ ] Final Test: 50 items; first submitted attempt is preserved as the
      research measure; retry form is labelled with the next attempt number;
      best score and attempt count display; reward and badge award once.
- [ ] Survey renders and submits once; no answer key; closed state hides the
      submit action.
- [ ] Research export CSV/XLSX/SQL includes chapter results, mission results,
      and Pre-Test/Final Test versions and scores.
- [ ] PDF summary renders the same totals.

### 4.6 Gamification, roles, and attendance

- [ ] XP ledger total, level, and leaderboard order match ledger events.
- [ ] `64110001` XP total remains exactly 2300 after deploy; no retroactive
      `lesson_read` rows are added for the completed learner.
- [ ] Badges page shows earned and locked badges with their criteria and the
      All / Earned / Locked counts derived from real badge rows; earned status
      comes only from real award rows; labels and award rules show the
      9-chapter CAI copy after `20261224000100_badge_copy_cai.sql`.
- [ ] Learner, teacher, and admin nav sets match Phase 1; teacher cannot open
      admin-only pages; admin can reach all admin surfaces.
- [ ] Teacher progress page shows chapter progress; review queue remains
      unavailable.
- [ ] Attendance: duplicate learner rows rejected, behavior points lock after
      award, invalid dates return 400 with Thai copy, saved totals equal
      preview and ledger.
- [ ] Admin users/consent/role/provisioning/publication/audit/export/health
      surfaces load and act; mutation results stay in the console with Thai
      feedback.

### 4.7 Thai-only correctness

- [ ] Every major page renders Thai UI and Thai content only; no raw keys
      (`namespace.key`), `{placeholder}` leakage, or English debug strings.
- [ ] Instrument pages render one prompt per item; no Thai plus English
      duplicate stack.
- [ ] No language selector exists in the header, drawer, or settings.
- [ ] Page metadata titles are Thai and per-page; the 404 and error states are
      Thai.
- [ ] Route crawl finds zero `/th` or `/en` links from public and signed-in
      pages.
- [ ] Unknown or malformed chapter/lesson slugs return Thai 404/redirect
      states, never raw RPC identifiers.

### 4.8 Accessibility and responsive

- [ ] Existing axe specs pass; no duplicate `tabindex="0"` on non-interactive
      badges, pills, or progress bars.
- [ ] Keyboard: skip/nav/forms/gallery/lesson steps reachable; visible focus;
      dialogs trap focus and close on Escape.
- [ ] 360px, 768px, and 1280px: no horizontal scroll or overlapping HUD/nav.
- [ ] `prefers-reduced-motion` stops non-essential animation.

### 4.9 Reliability and logs

- [ ] Reload after a submit does not duplicate attempts, XP, or badges.
- [ ] A transient network failure shows a Thai state with retry, not a crash.
- [ ] No hydration mismatch or console error on major pages.
- [ ] Vercel deployment/runtime logs and Supabase Auth/PostgREST/Storage logs
      show no unexpected error burst and no raw upstream errors reaching UI.

### 4.10 Slide gallery delivery (operations)

- [ ] `ppg-lesson-slides` bucket is public; catalog rows load for an
      authenticated learner on an open chapter.
- [ ] After the operations re-upload, `node scripts/check-slide-delivery.mjs`
      passes for checked objects (HTTP 200, `image/*`, max-age >= 30 days).
- [ ] Current production state before re-upload is recorded honestly:
      objects serve `Cache-Control: private, no-cache`; Supabase image
      transforms endpoint returns 403 (not enabled).
- [ ] Slide alt text remains generic pending D7; no source content is edited.
- [ ] `/gallery` exposure is recorded as public pending D3.

## 5. Execution

1. Run the local gates from `docs/operations/release-checklist.md`
   (typecheck, lint, content validation, build, unit/component, seam, e2e).
2. Follow the production change sequence in `docs/operations/runbook.md`
   section 4: backup verified, preflight invariants captured, migration SQL
   applied through the Management API with its history row, database checks
   passed, then squash-merge to `main` and wait for the Vercel deployment.
3. Run `scripts/verify-production.sh <ref>` and record output.
4. Walk this checklist with authenticated production sessions for each role,
   using owner/staff accounts and test learners only.
5. Measure TTFB (median of three warm runs) and record `x-vercel-id`; record
   `iad1` as expected while D6 is pending.
6. Compare post-deploy invariants with preflight: `64110001` XP 2300,
   profile role counts, attendance baseline, migration count 53 and head
   `20261224000100_badge_copy_cai`.
7. Fix failures and re-run until all checks pass; record results in
   `docs/testing/production-test-results.md` and the release note.

## 6. Out of scope

- Load or soak testing beyond a few concurrent requests.
- Vercel plan or Supabase region changes (owner decision D6).
- Content sign-off for chapters 4-9 or slide alt text (owner decision D7).
- Mini-games and their reward policy (Phase 3, D8/D9).
- Changing `/gallery` exposure (owner decision D3).
- Editing the owner's source content or re-uploading slides without the
  documented out-of-band script.
