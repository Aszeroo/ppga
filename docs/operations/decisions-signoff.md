# Owner decisions D1-D9: status and sign-off

Status reflects the code, migrations, and copy in this repository as of
2026-12-30 (Phase 3 admin-only preview live on `main@04221fb`, PR #162
merged; rollout backup `~/ppga-backups/auto/2026-12-30T01-16-21-753Z`;
58 migrations applied). The nine Learning Arcade games are seeded `draft` in
production and published only by local `supabase/seed.sql` for development;
learners and teachers cannot see them. The owner tests them through
`/admin/arcade` (admin-only preview: no XP, attempts, or stats writes).
Publishing games to learners requires a separate owner-approved publish step
after D7/D8/D9 sign-off. A decision is not approved until the owner records a
name, role, decision, and date. Placeholders below are intentionally blank;
do not fill them on the owner's behalf.

Status values used here: **Implemented (verified in code)**, **Partially
implemented**, **Pending owner**, **Pending Phase 3**.

## Status table

| ID | Decision | Code status (2026-12-21) | Evidence in repo | Owner sign-off |
|---|---|---|---|---|
| D1 | Final Test attempt policy: keep retries and rewrite copy, or make it single-attempt/immutable and hide the form after submit | **Implemented (verified in code):** retries remain. The first submitted attempt is preserved as the research measure, later submits append attempts, and the best score is shown. Copy calls the first attempt the research result and labels each retry with its attempt number. | `app/[locale]/post-test/page.tsx` (first/best/attempts receipt, `retryFormHeading`, attempt number in form attributes); `messages/th.json` `posttest` keys; `docs/adr/0005-adopt-cai-chapter-assessment-model.md`; `test/seam/finalTest.test.ts` | Pending. Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D2 | Reading claim (+20 XP) for already-completed lessons: backfill, allow retroactive claims, or gate the button after completion | **Implemented (verified in code):** no retroactive backfill. The UI closes the claim when the lesson's chapter or module is completed (`deriveLessonReadPolicy` -> `closed`), an existing ledger row stays idempotent (`already`), and in-progress learners keep the normal claim. The database RPC enforces the same rule. Completed learner `64110001` stays at 2300 XP. | `lib/lessonRead.ts`; `lib/sup/lessonRead.ts`; `components/LessonPlayer.tsx`; `supabase/migrations/20261223000200_lesson_read_completion_gate.sql` (`ppg_mark_lesson_read` returns `lesson_completed`); `test/unit/lessonRead.test.ts`; `test/seam/lessonReadCompletion.test.ts` | Pending. Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D3 | `/health` visibility and `/gallery` exposure: keep public, gate behind login, or remove from production | **Partially implemented:** `/health` is login-gated (`protectedRoutes` in `middleware.ts`) and renders Thai status copy; `/api/health` remains public with minimal `{status, detail}` JSON and `no-store` for the production probe. `/gallery` is **not** in the protected-route list and is still public; its exposure is pending the owner decision. | `middleware.ts` (`protectedRoutes`, `publicApiPaths`); `app/[locale]/health/page.tsx`; `app/api/health/route.ts`; `lib/sup/health.ts`; `test/unit/middlewareGateState.test.ts`; `test/unit/adminProvisioningAuditUi.test.ts` | Pending for `/gallery` exposure (and confirmation of the `/health` split). Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D4 | Staff permission boundary: teacher access to research export and publication status; admin nav learner management | **Implemented as shipped in Phase 1 (verified in code):** `/admin/users`, `/admin/audit`, `/admin/publication` are admin-only; `/admin/export` and `/admin/provisioning` are staff (`admin` or `teacher`); all other `/admin` paths fail closed as admin-only. Nav sets: learner (`home`, `course`, `badges`, `leaderboard`, `profile`); teacher (`home`, `progress`, `students`, `attendance`, `profile`); admin (`home`, `progress`, `attendance`, `publication`, `export`, `users`, `provisioning`, `audit`, `health`, `profile`, 10 items with no `/teacher/students` entry). | `lib/adminAccess.ts`; `components/Nav.tsx`; `app/[locale]/admin/layout.tsx`; `test/unit/adminAccess.test.ts`; `test/unit/adminProvisioningAuditUi.test.ts` | Pending owner confirmation of the shipped permission and nav sets. Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D5 | Demo accounts (`64110001`, `64110002`) in the production roster: label as test accounts or move out of class views | **Implemented (verified in code):** both seeded IDs are recognized as demo accounts and labeled as test accounts in teacher attendance and teacher progress views. No personal data is added. | `lib/demoAccounts.ts` (`DEMO_STUDENT_IDS`, `isDemoStudentId`); `components/AttendanceBoard.tsx`; `components/TeacherProgressBoard.tsx`; `messages/th.json` `attendance.testAccount` / `teacherProgress.testAccount` | Pending owner sign-off on labeling versus moving the accounts out of class views. Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D6 | Vercel plan/region: upgrade to place functions in `sin1` beside Supabase, or accept `iad1` latency and document it | **Pending owner.** Code keeps `preferredRegion = 'sin1'` in `app/layout.tsx` and `app/api/health/route.ts`, but the current Hobby plan ignores it; functions execute in `iad1`. No region optimization is claimed. TTFB and `x-vercel-id` are recorded at rollout. | `app/layout.tsx`; `app/api/health/route.ts`; `docs/operations/runbook.md` section 6 (D6 region reality); `scripts/verify-production.sh` prints `x-vercel-id`/TTFB and warns on `iad1` | Pending owner decision (upgrade plan or accept `iad1`). Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D7 | Content sign-off: owner/advisor approval for fixing chapters 4-9 defects, Thai terminology, and slide alt text | **Pending owner/advisor.** Chapters 4-9 lesson content and slide catalogs were imported (`20261220000100_lesson_content_ch04_09.sql`, `20261220000200_lesson_slide_galleries_ch04_09.sql`). Slide alt text (`alt_th`/`alt_en`) remains generic (chapter and slide number only). Phase 2 did not edit the owner's source content; badge copy migration `20261224000100_badge_copy_cai.sql` only rewrites database badge labels and award rules. | `supabase/migrations/20261220000100_lesson_content_ch04_09.sql`; `supabase/migrations/20261220000200_lesson_slide_galleries_ch04_09.sql`; `supabase/migrations/20261224000100_badge_copy_cai.sql`; `components/SlideGallery.tsx` | Pending owner/advisor sign-off on chapters 4-9 content, Thai terminology, and slide alt text. Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D8 | Mini-game reward policy: game score plus capped XP, badges only, or score only; daily cap; separate Arcade best-score board | **Provisional implementation (owner sign-off pending).** Phase 3 (live admin-only preview at `main@04221fb`; games remain `draft` and invisible to learners/teachers) implements the plan's recommended default: separate game score 0-1000/stars 1-3; +10 XP on first clear (score >= 600) per game via `ppg_xp_ledger` event `game_clear`; 50 XP/day cap in Asia/Bangkok; no XP on replay/not-cleared; no public arcade board. Catalog `cleared` badge is pass-based (any passed attempt with score >= 600 OR a `game_clear` ledger row, so a daily-cap pass still shows cleared), while the XP reward itself stays ledger/cap based and `ppg_game_start.reward.cleared` remains the ledger flag. Games are seeded `draft` until D7/D8/D9 sign-off; local `seed.sql` publishes only for development. Open risk for D8: post-submit review reveals correct answers and explanations, so a learner can submit, read feedback, replay, and clear for the first-clear +10 XP; current reward behavior is unchanged pending the owner's choice to withhold explanations or limit first-clear XP to a first-attempt pass. | `docs/plans/2026-12-21-learning-arcade-mvp.md`; `supabase/migrations/20261225000100_learning_arcade_schema.sql`; `20261225000200_learning_arcade_mvp_content.sql`; `lib/games.ts`; `test/seam/arcade.test.ts` | Pending owner sign-off (D8). Owner name: ___ Role: ___ Decision: ___ Date: ___ |
| D9 | Mini-game MVP scope: three reusable templates and three chapters; which games are must-have before extending to all 9 | **Provisional implementation (owner sign-off pending).** Phase 3 (live admin-only preview at `main@04221fb`; games remain `draft` and invisible to learners/teachers) implements the plan's recommended MVP and extends it: Text Doctor (chapter-04, slide_clinic), Chart Match (chapter-06, chart_lab), Timing Director (chapter-08, stage_cue), plus chapter/dashboard entry points and a reusable game shell. The remaining six chapter games are included (story_order chapters 1/2, hotspot chapters 3/7/9, slide_clinic chapter 5; 9 games / 54 items total, seeded draft pending D7) and local `seed.sql` publishes all nine for development; the arcade board, teacher summary, and class pilot (GAME-06/GAME-08) remain pending. | `docs/plans/2026-12-21-learning-arcade-mvp.md`; `app/[locale]/course/[moduleKey]/game/page.tsx`; `components/games/*`; `test/seam/arcade.test.ts` | Pending owner sign-off (D9). Owner name: ___ Role: ___ Decision: ___ Date: ___ |

## Owner sign-off record

Use one row per decision when the owner decides. Until then every row stays
pending; do not infer approval from shipped code.

| Decision | Owner name | Role | Decision (approved / changes requested / rejected) | Date | Notes |
|---|---|---|---|---|---|
| D1 | | | pending | | |
| D2 | | | pending | | |
| D3 | | | pending | | |
| D4 | | | pending | | |
| D5 | | | pending | | |
| D6 | | | pending | | |
| D7 | | | pending | | |
| D8 | | | pending | | |
| D9 | | | pending | | |

## Residual decision notes

- **D3:** `/gallery` stays public in this branch. Gating it would add it to
  `protectedRoutes` and update the route tests; that change should wait for the
  owner's decision. `/api/health` stays public because the read-only production
  probe depends on it.
- **D6:** production still reports `iad1` (expected `x-vercel-id` ending in
  `::iad1`). See `docs/operations/runbook.md` section 6 for the read-only
  header/TTFB command. Record TTFB in the release note; do not describe the
  region as optimized until the owner decides.
- **D7:** no source content was edited in Phase 2. Changing slide alt texts or
  chapters 4-9 copy requires owner/advisor approval and a new migration
  (applied migrations are immutable, ADR-0003).
