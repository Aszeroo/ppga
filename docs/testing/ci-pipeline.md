# CI pipeline

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests against `main`. The workflow has three jobs. `e2e` depends on both `typecheck` and `test`, so a type, lint, copy, or unit failure stops before the expensive browser run. Concurrency cancels an in-progress run when a newer commit lands on the same ref.

## Job order and gates

### `typecheck`

Runs `npm run typecheck`, `npm run lint`, `npm run validate:thai`, `npm run validate:copy`, and `npm run validate:content -- --strict` in that order.

`validate:thai` runs `python3 scripts/validate-thai.py`. It rejects Thai combining-mark corruption in `messages/th.json`.

`validate:copy` runs `node scripts/validate-copy.mjs`. It scans every leaf string in `messages/th.json` and fails on the login typo, ASCII `...`, `Immutable` tags, `Final Project` and other retired flow terms, raw debug strings and patterns (`network error`, HTTP status codes, `NEXT_PUBLIC_`, `permission_denied`, `no session`, `not-configured`, `undefined`, `[object Object]`), and raw i18n key leaks for any top-level message namespace.

`validate:content` replays the migrations into memory because this job has no Postgres. It checks the effective seeded Thai copy, placeholder seed markers, CAI assessment blueprints, and the content tickets (#78-#84). The run uses `--strict`, so any pending content item fails the job; the current seed set has none.

### `test`

Runs `npm run test` (`vitest run`), which covers `test/unit`, `test/component`, and `test/seam`. No Supabase stack runs here, so the database seam files skip themselves through their `supabase status` guard and the unit and component suites still execute.

### `e2e`

Runs after `typecheck` and `test` succeed. The job starts a local Supabase stack from the repo migrations and writes the deterministic local keys into the gitignored `.env.local`. It never uses production credentials. The order inside the job is:

1. Stop stale local Supabase containers and free port 54322.
2. `supabase start`, then write `.env.local` from `supabase status --output json`.
3. `supabase db reset` for one fresh baseline. Playwright's `globalSetup` skips its own reset when `PPG_E2E_SKIP_DB_RESET=true`, which the workflow sets.
4. `npm run validate:content -- --mode live --strict` to confirm the replayer and the strict live scan agree.
5. `npm run test:seam` to execute the real-database seam suite.
6. `npm run build`, install Chromium, and run `npx playwright test`.
7. Upload failure artifacts.

## Real-database seam tests

`npm run test:seam` runs the full Vitest suite over `test/seam` against the local stack, covering RLS and role denial, Phase 0 security and session authority, attendance validation and duplicate rows, content integrity, reviews, provisioning, exports, and the CAI flows (including the chapter mini-check/lesson-step and archived-access seams). The `lessonSteps` and `archivedAccess` seam files were repaired to match the current CAI seed and are included again.

Locally the same command runs against the developer's local Supabase stack when it is up:

```sh
npm run test:seam
```

For the complete local suite with the live database stack (unit + component + seam) use
`npx vitest run --maxWorkers=2`; higher worker counts can push the shared local Postgres
past the per-test psql timeout.

## Playwright reporters and failure artifacts

`playwright.config.ts` selects `line` and `html` reporters when `CI` is set. The HTML report is written to `test/e2e/report` (the same folder local runs use). Traces are captured on failure.

On failure the workflow uploads two artifacts:

- `playwright-report` from `test/e2e/report/`
- `test-results` from `test-results/` (per-test traces and screenshots)

Both steps use `if: failure()` and `if-no-files-found: ignore`, with 7-day retention. Nothing is uploaded when the run passes.

## Local checks

Run the fast gates before pushing:

```sh
npm run typecheck
npm run lint
npm run validate:thai
npm run validate:copy
npm run validate:content -- --strict
npx vitest run --maxWorkers=4 test/unit test/component
```

For the Phase 2 browser regression specs against an already reset local stack and a running production build:

```sh
PPG_E2E_SKIP_DB_RESET=1 npx playwright test test/e2e/06-route-crawl.spec.ts test/e2e/07-perf-budget.spec.ts --reporter=line
```

`test/e2e/06-route-crawl.spec.ts` covers anonymous redirects, legacy prefix redirects, the Thai 404, learner/teacher/admin route crawls with Thai metadata and clean copy, role doors, and soft-navigation i18n. `test/e2e/07-perf-budget.spec.ts` covers HTML size budgets, the background prefetch/RSC request count on `/course`, the public static assets, and CSP or console errors on key pages. Both specs open the learner gate through the admin console for `64110002` and restore the seeded baseline (flags, pre-test responses, and gate audit rows) in `afterAll`.
