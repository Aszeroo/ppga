# PPGA — Gamified CAI Course for 21910-2006 Presentation Program

A Thai-only gamified computer-assisted instruction (CAI) platform for vocational learners in the subject 21910-2006 Presentation Program (B.E. 2567 curriculum), delivered as nine chapters with PowerPoint as the primary software example.

## Stack

Next.js (App Router, TypeScript) + Supabase (Auth, Postgres, Storage), GitHub → Vercel. Zod validation for API inputs; Vitest, React Testing Library, Playwright.

## Documentation & operations

- **Runbook** — env vars, Supabase link/migrations, the `ppg-submissions` bucket, deploys, rollback, known failure modes, post-deploy health checks: [`docs/operations/runbook.md`](docs/operations/runbook.md).
- **Production probe** — `scripts/verify-production.sh` checks the public health endpoint, the served build generation, and the Supabase host's DNS. Read-only, takes no credentials, prints no secrets. Run it after every deploy (and pass the project ref for the DNS check).
- **Course & assessment model** — PPGA delivers the CAI course for 21910-2006 Presentation Program as 9 chapters. Each chapter runs a pre-test, lessons with inline mini-checks, one Knowledge Mission, and a post-test at 70% or higher to unlock the next chapter. A global 50-item Research Pre-Test and a 50-item Final Test form the research pair. The vocabulary is in [`CONTEXT.md`](CONTEXT.md); the decisions and item blueprint are in [`docs/adr/0005-adopt-cai-chapter-assessment-model.md`](docs/adr/0005-adopt-cai-chapter-assessment-model.md). Practical Missions and rubric scoring are legacy and soft-archived.
- **UI design** — the app implements the user-authored V3 design; the decision is recorded in `docs/adr/0004-adopt-user-authored-v3-design.md`.
- **Middleware** — the app runs `middleware.ts` on Next 16 (the installed version). Next 16 deprecates the `middleware` convention in favour of `proxy.ts` (same functionality; `npx @next/codemod@canary middleware-to-proxy` migrates it — see `node_modules/next/dist/docs/01-app/02-guides/upgrading/version-16.md`). The rename is tracked as future work; `middleware.ts` remains the file in use.


## Scripts

- `npm run dev` — Next.js dev server (local dev)
- `npm run build` — production build (Vercel build step)
- `npm run start` — serve production build
- `npm run lint` — ESLint flat config (env/secret guards)
- `npm run typecheck` — `tsc --noEmit`
- `npm run validate:content -- --strict` — seeded content gate (replay; add `--mode live --strict` with local Supabase)
- `npm run test` / `test:watch` — Vitest
- `npm run verify:production` — read-only production probe (`scripts/verify-production.sh`)
- `npm ci` — CI install path

## Supabase CLI migration workflow (dev/preview/prod)

The workflow lives in `supabase/`:

- `supabase/config.toml` — `supabase init`-style local configuration (`project_id = "ppga"`).
- `supabase/migrations/<timestamp>_name.sql` — schema as versioned migrations.
  The baseline `20260925000000_health_table.sql` creates the `ppg_health`
  table the health endpoints query.

Commands (run from the project root; the CLI is available via `npx supabase …`):

```bash
npx supabase init              # already run once — supabase/config.toml is committed
npx supabase start           # local Postgres (dev environment), seeds, UI
npx supabase migration new  # create a new migration file
npx supabase migration up   # apply local migrations to the local database
npx supabase link --project-ref <ref> # link to the hosted project (preview/prod)
npx supabase db pull        # capture an existing schema from the linked project
npx supabase db push        # push local migration changes to the linked project
npx supabase migration list --linked  # drift check: remote history vs local files
```

The private `ppg-submissions` storage bucket rides migration
`20260926001000_practical_missions_submissions.sql` (idempotent insert + RLS
policies) and `supabase/seed.sql` for the local stack; hosted verification and
the dashboard fallback are in runbook §4.

Environment mapping:

- **dev** — `supabase start` local Postgres; run migrations with `supabase migration up`.
- **preview** — link to the Supabase preview project ref and `supabase db push`.
- **production** — link to the production project ref and `supabase db push`.

All three environments must get the same migrations; never modify the remote database directly.

## Environment secrets

Copy `.env.example` — the file documents every variable and is not committed itself.

- Browser-visible: `NEXT_PUBLIC_SUP_URL`, `NEXT_PUBLIC_SUP_ANON_KEY`.
  **Only the anon key reaches the browser.** Anything with the `NEXT_PUBLIC_`
  prefix is bundled for the client — nothing else may be.
- Server-only: `SUP_URL`, `SUP_SERVICE_ROLE_KEY`.
  The service-role key exists only server-side via environment variables.
  The scaffold enforces it two ways:
  1. `lib/sup/server.ts` carries `import 'server-only'` — a build-time guard
     if any Client Component imports it.
  2. `eslint.config.mjs` adds `no-restricted-imports` / `no-restricted-syntax`
     rules banning browser-context use of the server client factory and reading
     `SUP_SERVICE_ROLE_KEY` outside server-only files.

Secrets are provided by your deploy environment (Vercel/Supabase project secret sets), never committed. The Production-scope listing, re-set procedure, and the secret-value rules live in [`docs/operations/runbook.md`](docs/operations/runbook.md) §1.

## Health page

- `/health` (App Router page) performs a real Postgres query via the server-side Supabase client and renders connectivity status with loading/empty/error states.
- `/api/health` (route) returns the same JSON shape for tooling.

## Vercel deployment (operator action, preview + production)

The framework is auto-detected by Vercel (Next.js); production is aliased to
`https://ppga.vercel.app`. Deployment steps — run when you have your Vercel credentials:

```bash
vercel deploy --preview --token <vercel-token>  # preview environment
vercel deploy --prod --token <vercel-token>  # production environment
```

The earlier "reachability pending operator action" note is stale: production was
restored in #48 (2026-10-08). The 2026-10-19 data-layer regression is tracked in
#64 — the owner restore checklist, env-var procedure, migration drift checks,
bucket provisioning, deploy/rollback and post-deploy health checks all live in
[`docs/operations/runbook.md`](docs/operations/runbook.md).

## CI

`.github/workflows/ci.yml` runs three jobs on pushes to `main` and pull
requests: `typecheck` (TypeScript, ESLint, Thai/copy validators, and strict
content validation over replayed migrations), `test` (Vitest), and `e2e`
(local Supabase stack, strict live content validation, seam tests, production
build, and Playwright). No secrets are committed; real-database tests are
guarded by the presence of `SUP_*` environment variables so the pipeline passes
without credentials.

## Ticket #3 — Auth, roles & profiles

Authentication against the role model: Learners log in with provisioned
student-ID credentials, change their password, and log out. Roles (Learner /
Teacher / Admin) live on the profile (`ppg_profiles`) and are enforced by RLS
from day one; the first Admin is seeded by a migration, not hand-created in the
dashboard.

Routes:

- `/login` — student-ID handle + password (JSON POST to `/api/auth/login`)
- `/api/auth/login` — sign-in against the real Supabase Auth service; the token
  bundle lands in `httpOnly`, `SameSite=lax` cookies on `/`.
- `/api/auth/logout` + `/logout` — the refresh token is revoked at the service
  and both session cookies are cleared.
- `/api/auth/change-password` + `/change-password` — PUT to the service; the
  weak-password / reauthentication / same-password gate renders verbatim.
- `/profile` — name, student ID, and role only; the XP/Level HUD lives in the
  shell and dashboard, not on the profile page. The row is read from Postgres
  with the user's own JWT so RLS decides what the user may see.
- `middleware.ts` guards `/profile`, `/change-password`, `/logout`: an
  unsigned request redirects to `/login` (the unauthorized state), never a
  blank screen.

### Seeded credentials (documented, NOT real secrets)

`20260925000110_seeds.sql` inserts these rows into `auth.users` (the trigger
materialises each `ppg_profiles` row; role and student-ID come from
`raw_user_meta_data`). Use them only against `supabase start`'s local instance.

| Handle (login identifier) | Password (local-only) | Role |
|---|---|---|
| `admin` | `ppga-test-2026` | admin |
| `teacher` | `ppga-test-2026` | teacher |
| `64110001` | `ppga-test-2026` | learner |
| `64110002` | `ppga-test-2026` | learner |
| `64110003` | `ppga-test-2026` | teacher |

The handle maps to a synthetic email `<handle>@ppga.local` — Supabase Auth
treats the student-ID as the login identifier without requiring a real email.
No `signup` route, page or API exists: self-registration is blocked by RLS's
insert policy (`admin` only) and by the absence of any self-registration
surface.
## Ticket #16 — Research export (CSV / XLSX / SQL)

The Admin/Teacher Export page (`/admin/export`) extracts the research tables —
one row per participant with the Pre-Test, Post-Test, rubric totals, the
Satisfaction Survey and the REAL student identity (`student_id`, `full_name`)
per the spec decision. The extract, the SQL dump and the audit INSERT all
happen inside the database (`ppg_research_export` — one call, one audit
event); the Next.js layer only streams the bytes.

Routes:

- `/admin/export` — the Export page: the teacher/admin-gated preview (counts
  per instrument, NO audit — a page view is not an export run) + the three
  download links; a learner who reaches it sees `denied` because the
  DATABASE's function gate refused them.
- `/api/export/research?format=csv|xlsx|sql` — the audited download:
  **CSV** (UTF-8 BOM + CRLF + RFC 4180 escaping so Thai reads in Excel),
  **XLSX** (a real workbook via `write-excel-file` — one dependency,
  `fflate`), **SQL** (a restorable transaction script: one BEGIN/COMMIT,
  every INSERT `ON CONFLICT DO NOTHING`, learner profiles + the five
  research tables — never the audit stream, never `auth.users`). A re-run of
  the dump is a no-op, never a duplicate.
- `/api/export/preview` — the page's state read (teacher/admin-only).

Every export run writes exactly one `ppg_audit_events` row on the SAME DB
call (who = `actor_id`, what = `action` + `details.format` +
`details.participant_count`, when = `created_at`). The format gate refuses
anything beyond csv/xlsx/sql — the PDF report is issue #17. The empty cohort
is a normal result: header-only CSV/XLSX, a commented 0-INSERT dump, still
audit-logged. `middleware.ts` guards `/admin/export` alongside the rest of
the console.
