# PPGA audit remediation plan

Date: 2026-12-20
Status: draft for owner approval. Implementation has not started.
Baseline: production `main@6b12f93` (Thai-only, prefixless URLs).
Inputs: ten parallel audits covering learner, teacher, admin, accessibility/responsive,
security/auth, chapters 1-9 content, performance/network, edge/error states, and a
local write-flow/adversarial pass. Production audits were read-only; local write tests
used throwaway data and restored the local seed state.

## How to read this plan

Tasks are numbered in execution order, highest impact and risk first. Priority labels:

- **P0 / Critical**: authorization, research-data integrity, or a learner/teacher flow
  that cannot be completed correctly.
- **P1 / High**: major correctness, accessibility, admin usability, or performance gap.
- **P2 / Medium**: important polish, copy, consistency, and hardening.
- **P3 / Low**: nice-to-have improvements.

Effort is a rough engineer-day estimate for one developer plus review, not a schedule
commitment. Tasks in the same band can run in parallel when they do not share files.
Every database change needs a fresh backup, a migration file, replay/live validation,
and production application through the documented migration path.

## Owner decisions needed before or during the work

| ID | Decision | Affects |
|---|---|---|
| D1 | Final Test attempt policy: keep retries (current backend) and rewrite copy, or make it single-attempt/immutable and hide the form after submit? | LEARN-03 |
| D2 | Reading claim (+20 XP) for already-completed lessons: backfill the ledger, allow retroactive claims, or gate the button after completion? | LEARN-05 |
| D3 | `/health` visibility and `/gallery` exposure: keep public, gate behind login, or remove from production? | LEARN-04, ADMIN-06 |
| D4 | Staff permission boundary: should teachers access research export and publication status? Should admin nav include learner management? | ADMIN-01, ADMIN-02, TEACH-03 |
| D5 | Demo accounts (`64110001`, `64110002`) in the production roster: label as test accounts or move them out of class views? | TEACH-04 |
| D6 | Vercel plan/region: upgrade to place functions in `sin1` beside Supabase, or accept `iad1` latency and document it? | INFRA-01 |
| D7 | Content sign-off: owner/advisor approval for fixing chapters 4-9 defects, Thai terminology, and slide alt text. | CONTENT-01, CONTENT-02 |
| D8 | Mini-game reward policy: separate game score plus capped XP, badges only, or score only; daily cap; whether to add a separate Arcade best-score board. | GAME-02, GAME-04, GAME-06 |
| D9 | Mini-game MVP scope: start with 3 reusable templates and 3 chapters, and which games are must-have before extending to all 9. | GAME-01, GAME-04, GAME-05 |

## Phase 0 — Critical security and journey blockers

### 1. SEC-01 — Synchronize role changes with auth authority and sessions
Priority: P0. Effort: M.
Problem: `ppg_change_role` updates only `ppg_profiles.role`. The JWT role comes from
`auth.users.role`, so a demoted admin keeps admin powers and can re-promote itself;
a promoted learner/teacher cannot use the new role.
Work: decide the single source of truth (prefer `ppg_profiles.role` in every gate or
update `auth.users.role` in the same transaction); revoke sessions on role change;
add a server-side role check in middleware/layout plus RPC/RLS checks; add an audit
row and tests for demotion, promotion, and self-change denial.
Done when: demoted admin loses admin RPC/page access immediately (or at next token
check), promoted staff gain access after re-login, and both paths have regression tests.

### 2. SEC-02 — Lock down learner profile self-writes
Priority: P0. Effort: M.
Problem: the `ppg_profiles_update` policy lets a learner update their own
`consent`, `prettest_unlocked_override`, `student_id`, and `must_change_password`
through PostgREST, bypassing audited admin/teacher flows and desynchronizing the login
email.
Work: restrict self-update to display name only (or RPC-only); move handle changes to
the existing server route that updates the auth email atomically; make consent,
override, and password flags admin/RPC-only; add explicit denial tests on local
PostgREST with a learner JWT.
Done when: learner PATCH of each protected field is rejected, audit rows are written
only by intended flows, and profile/auth email remain aligned.

### 3. SEC-03 — Close direct-write research integrity gaps
Priority: P0. Effort: M.
Problem: learners can insert rows into `ppg_audit_events` (forged audit trail) and can
insert a submitted Pre-Test response with an arbitrary score (bypassing the 50-item
test). Post-Test/Survey insert policies have the same shape.
Work: remove learner INSERT on audit events; make response tables RPC-only or enforce
server-owned columns (`score`, `submitted_at`, `instrument_version`, language) with
insert policies/triggers; add adversarial RLS tests for audit, Pre-Test, Post-Test,
and Survey.
Done when: direct inserts fail for learners, legitimate RPC submissions still pass,
and exports/preview counts cannot be forged.

### 4. SEC-04 — Normalize middleware matching and dotted paths
Priority: P0. Effort: S/M.
Problem: protected-route checks are case-sensitive; `/Admin/users` returns 200
instead of redirecting to `/login`. The middleware matcher skips any path containing a
dot, so `/x.y/admin/users`, `/robots.txt`, `/favicon.ico`, and `/foo.txt` render the
app shell with 200. Middleware-only gates (must-change, consent) can be sidestepped.
Work: lowercase-normalize path comparisons; strip trailing slashes; narrow the matcher
to only real static assets/_next/api; validate the internal locale segment and return
`notFound()` for anything except `th`; add tests for uppercase/dotted/encoded paths.
Done when: anonymous and gated users get the same redirect for case/path variants,
dotted unknown paths return 404, and no privileged metadata is served.

### 5. SEC-05 — Make password-reset session revocation match its claim
Priority: P0. Effort: M.
Problem: reset deletes refresh tokens/sessions and returns `sessions_revoked: true`,
but an existing access JWT remains valid until its expiry (about one hour).
Work: either add a server-side session/token version check used by server routes and
RPCs, shorten access-token lifetime for reset users, or rename the response/audit
claim to what is actually guaranteed. Revoking all sessions should invalidate active
cookies promptly.
Done when: a learner session issued before reset gets 401/redirect immediately, and
the response/audit text is accurate.

### 6. LEARN-01 — Fix Pre-Test submission flow and gate-cookie lifecycle
Priority: P0. Effort: M.
Problem: after a valid Pre-Test submit the browser lands on raw JSON; the
`ppga_pretest_submitted` cookie is only refreshed at login and lives 24 hours while
the session is 7 days, so learners are re-gated to `/pre-test` after a day. Admin
consent/override changes also wait for a new login because middleware reads cookies.
Work: after submit, set/refresh gate cookies and return a Thai receipt/`/course`
redirect (like chapter tests' 303 pattern); either give gate cookies the session
lifetime or have middleware read DB/refresh flags on request; update consent/override
handling so the next request sees the new state; fix `/pre-test` links that loop back
to `/pre-test`; add a fresh-learner browser test for submit → `/course` and a
clock/expiry regression test.
Done when: a learner completes Pre-Test without logging out, course opens on the next
request, and admin gate changes take effect without re-login.

### 7. LEARN-02 — Restore and redesign Knowledge Mission entry
Priority: P0. Effort: M/L (UI + content).
Problem: no learner page links to `/course/chapter-NN/mission`; the course map says
mission incomplete while showing a passed chip. Mission forms repeat the question stem
inside every option, have no fieldset/radiogroup, and expose legacy vocabulary and raw
English diagnostics.
Work: add mission links to chapter overview, course map, and dashboard/next-action
where applicable; make mission status consistent between visible text and accessible
name; render each question prompt once with accessible `fieldset/legend` or
`radiogroup` and three clean option rows; replace legacy copy and remove raw
diagnostics (also outcome `pass` → Thai); update chapter status derivation.
Done when: a learner can reach every mission by clicking, all nine missions show six
prompts once each, status labels agree, and axe/keyboard checks pass.

### 8. LEARN-03 — Resolve Final Test / Post-Test contradictions
Priority: P0. Effort: M.
Problem: `/post-test` says submitted/immutable and single-attempt while rendering a
live 50-item retry form; intro still references Module 02; completed learners have no
link to `/post-test` or `/survey` from the course map. Decision D1 is required.
Work: implement the chosen attempt policy: if retries remain, remove immutable/single
copy, label the retry form clearly, show first/best/attempts consistently with units;
if single attempt, hide/lock the form and show only the receipt. Rename copy to
Final Test/`ข้อสอบปลายภาค`, remove stale module language and survey wording, add
course-map/nav links for the Final Test and Survey, and localize status tags.
Done when: copy, form state, and backend behavior agree in every state, and a
completed learner can reach their Final Test and Survey.

### 9. ADMIN-01 — Gate admin pages by role and remove raw backend errors
Priority: P0/P1. Effort: M.
Problem: learners and teachers receive HTTP 200 admin shells with role/consent/override,
publication, provisioning, and export controls visible; errors show raw
`permission_denied: ppg_admin_* is admin-only`.
Work: add a server-side role gate for `/admin/*` (layout/middleware/page) rendering a
clean Thai denial or redirect; hide admin forms/links from non-admin roles; map RPC
denials to friendly Thai copy; confirm every `/api/admin/*` and publication mutation
enforces admin server-side; decide D4 for export/publication access.
Done when: non-admin roles see no privileged forms and no raw RPC identifiers.

### 10. LEARN-04 — Replace invalid-route 200s and English debug output
Priority: P1. Effort: M.
Problem: malformed chapter/lesson keys return 200 with raw seed-shape errors;
mismatched pairs such as `/course/chapter-01/chapter-02-lesson-01` render the wrong
lesson under the wrong chapter; `/course/chapter-99` is a blank test shell; default
404 is English. Raw diagnostics also appear on locked/empty/error pages.
Work: validate chapter/lesson key format and chapter/lesson ownership server-side;
add a Thai `not-found` page inside the Shell with back links; return 404/410 for
invalid keys (or redirect to `/course`); map all diagnostics to Thai; reject a lesson
whose parent chapter differs; ensure every page renders an `h1`; update tests.
Done when: invalid/mismatched URLs have a clear Thai state and status, no raw English
DB/RPC strings are visible, and a valid lesson under its own chapter still works.

## Phase 1 — High-priority admin, teacher, and accessibility fixes

### 11. ADMIN-02 — Make `/admin/users` complete and usable
Priority: P1. Effort: M.
Problem: the table silently caps at 20 rows (19 learners + Teacher Three) while 29
learners exist; no pagination, search, role filter, or picker; forms require opaque
UUIDs that the page never displays and native validation shows English pattern errors.
Work: show all rows or add real pagination/filter/search; use a user picker/search
instead of raw UUID inputs; expose/copy profile id as secondary data; add inline Thai
validation; add tests for >20 users and hidden users.
Done when: all 29 learners are reachable, any user can be selected without knowing a
UUID, and there is no silent truncation.

### 12. ADMIN-03 — Repair the publication console
Priority: P1. Effort: M.
Problem: the form pattern only accepts legacy `module-NN` keys, so `chapter-NN` and
`chapter-NN-lesson-NN` cannot be submitted; labels include Cyrillic `мишен key` and
English `draft/archived/open/locked`; active and archived rows have duplicate numbers
and no visible keys.
Work: fix validation to accept chapter and lesson keys; group active vs archived or
course vs legacy; show the exact key and state per row; replace all copy with Thai;
add a scope/type indicator; add tests for chapter and lesson toggles.
Done when: an admin can toggle a chapter or lesson from the UI and every row is
identifiable without guessing.

### 13. TEACH-02 — Fix attendance correctness and validation
Priority: P1. Effort: M.
Problem: raising behaviour points from 5 to 10 does not award the difference while
the preview shows the higher total; duplicate learner rows in one save award XP from
the overwritten row; invalid calendar dates return 500 with raw DB error; the create
button sits outside a form and chapter select defaults to chapter-01.
Work: decide and implement behavior-point delta or clearly lock already-awarded
points and adjust preview; reject duplicate learner ids in one payload; validate real
calendar dates and return 400 with Thai copy; wrap create controls in a form or add
explicit validation; add a placeholder to chapter select; add integration tests for
save/re-save/duplicate/bad dates.
Done when: saved totals equal preview/ledger in all cases, duplicate requests cannot
double-award, and validation errors are Thai and 400.

### 14. TEACH-01 — Reduce teacher progress payload and fix dialog accessibility
Priority: P1. Effort: M/L.
Problem: `/teacher/progress` ships ~1.05 MB HTML / 777 KB outerHTML for 29 learners
because every closed dialog renders a full 9-row table; LCP ~1.9s idle; there is no
search/filter/sort; status pills are focusable (9 stops per dialog); focus can briefly
leave the modal.
Work: render dialog tables on open (fetch/stream detail per learner) or virtualize;
remove `tabindex` from non-interactive pills; ensure focus wraps inside native
dialog; add class search/filter/sort and clear summary labels/date formatting.
Done when: initial HTML is near other pages, dialogs still work at 390px, keyboard
focus stays inside, and 29 learners are manageable.

### 15. ADMIN-04 — Replace raw admin POST forms with in-console feedback
Priority: P1. Effort: M.
Problem: role, consent, override, and publication forms are native POSTs that navigate
to raw JSON on success/failure; no confirmation; audit `limit` accepts `NaN`/negative
values; many routes return 200 with `status:"denied"` and duplicated error prefixes.
Work: submit via client fetch with confirmation, disabled/busy state, Thai inline
success/error, and state refresh; validate `limit` schema; standardize status codes
(400 validation, 401 no session, 403 denial) and remove duplicated prefixes.
Done when: admin actions stay in the console and screen readers hear results; API
status semantics are consistent.

### 16. ADMIN-05 — Make provisioning previewable, safe, and audited
Priority: P1. Effort: M.
Problem: no client validation/preview/count/confirmation; 8192-character truncation
is silent; rejected lines are not audited; two buttons share the label
`สร้างบัญชี`; whitespace-only values pass client validity.
Work: parse and preview valid/invalid/duplicate line counts before submit; show Thai
template/help; confirm before creating; disable while busy; audit every line outcome
(fix the rejected-line RPC call shape); trim/handle empty rows and typical delimiters;
only show the printable handout after success.
Done when: an admin sees exactly what will be created and every attempt is auditable.

### 17. LEARN-05 — Completed-learner navigation and reading-claim policy
Priority: P1. Effort: M (decision D2 first).
Problem: completed learner dashboard has no CTA; Final Test card is not a link;
Survey/Pre-Test receipts are reachable only by circular URLs; 27 lessons still show
an unclaimed +20 XP read button (up to +540 XP) for an already-completed learner.
Work: add stable access to Final Test, Survey, and receipts from course/profile/nav;
decision on retroactive claims: backfill ledger or gate/hide button for completed
lessons; add tests for 2300 XP invariant and claim idempotency.
Done when: completed learners can reach every allowed surface and cannot see an
action whose reward policy is undefined.

### 18. A11Y-01 — Fix mobile drawer behavior
Priority: P1. Effort: S/M.
Problem: Escape and outside click do not close the drawer; Tab leaves the open
overlay and reaches obscured content; background scrolls; logout is clipped by 11px
at 390x844.
Work: handle Escape and outside pointer; move focus into the menu on open, trap or
close on focus exit, restore focus to toggle; lock background scroll; use safe dynamic
height/padding so all items fit or scroll inside; point `aria-controls` at the menu
container; update icon state when open.
Done when: keyboard/touch/escape/outside tests pass at 360/390 and no item is cut.

### 19. A11Y-02 — Remove noise from the accessibility tree
Priority: P1. Effort: M.
Problem: non-interactive badges (`role=note`) and status pills (`role=status`) carry
`tabindex="0"` (102 stops on `/post-test`, 20+ elsewhere) and names include tone
words (`กลาง — ...`); post-test radiogroups are named only `คำตอบ N` and do not
reference the question; lesson step buttons repeat `คำอธิบาย` and mobile active step
can sit off-screen; progressbars add tab stops.
Work: remove tabindex from badges/pills/progressbars unless interactive; simplify
accessible names; link each radiogroup to its prompt with `aria-labelledby` or
fieldset/legend; include step number in step-index names; auto-scroll active step
into view on mobile; raise small tap targets toward 44px (menu toggle, breadcrumbs
where eligible, compact buttons); audit `tabindex="0"` globally.
Done when: tab order contains controls/links/scroll regions only; screen-reader group
names include the question; axe + manual keyboard tests pass.

### 20. CONTENT-01 — Clean imported chapters and owner copy defects
Priority: P1. Effort: M + content owner review (D7).
Problem: chapter 5 lesson 2 repeats a heading/instructions and has two truncated
sentences; chapter 8 lesson 3 skips number 20; chapter 9 lesson 3 loses heading 5.5
and includes stray line `45.`; chapters 1-3 have numbering/heading anomalies; raw
`-->`, missing spaces, and inconsistent option letters remain.
Work: owner/advisor corrects source content; regenerate seed migration with the same
import pipeline; normalize numbering, spacing, arrows, option casing, and headings;
add content-integrity checks for duplicates/gaps/truncated endings where possible.
Done when: chapters 1-9 read cleanly, replay validation passes, and the owner signs
off on the revised text.

### 21. ADMIN-06 — Rebuild the audit view and health/profile/staff copy
Priority: P1/P2. Effort: M.
Problem: `/admin/audit` at mobile is ~44,000px tall with 882px rows and character-by-
character JSON wrapping; action names are English snake_case; timestamps are UTC ISO;
no filter/pagination; table wrapper lacks a label. `/health` leaks `ok`/`true` and is
public. Staff profile copy says `learner profile`/`student id`, and news cards point
to duplicate review route.
Work: card layout or minimum-width scroll table with labelled region; map action
names/fields to Thai; format timestamps in Asia/Bangkok; add limit/date/action
filters and pagination; fix health payload/copy and decide visibility (D3); neutral
profile copy; remove or redirect stale review card; decide admin nav learner entry
(D4).
Done when: audit is readable at 320/390 and 1280, health is user-friendly, and staff
profile copy matches the role.

## Phase 2 — Performance, security hardening, content polish

### 22. SEC-06 — Add security headers and API hardening
Priority: P1/P2. Effort: M.
Problem: no CSP/frame-ancestors, nosniff, Referrer-Policy, Permissions-Policy;
`x-powered-by` present; authenticated API JSON uses public cache-control; audited
exports are GET without origin check; some auth/validation routes return 200 instead
of 401/403/400; raw Zod English strings reach users; logout leaks upstream errors.
Work: configure headers in `next.config.ts`/middleware; disable powered-by; set
`private, no-store` on authenticated APIs; require same-origin check (or POST) for
audited exports; standardize status/error envelope; sanitize upstream errors; keep
raw upstream details in server logs.
Done when: header/cookie/status tests pass, no raw debug strings reach UI, and export
audit cannot be triggered cross-site.

### 23. CONTENT-02 — Improve slide gallery content and behavior
Priority: P2. Effort: M.
Problem: all 117 slide alt texts are generic; failed images have no fallback; rapid
same-tick clicks lose advances; reload resets slide; duplicate first-slide `<img>`;
storage sends `private, no-cache`; 1600px images average 127KB.
Work: meaningful alt text from slide titles/topics; error/retry state; functional
state update for rapid clicks; optional URL/hash/session persistence; remove duplicate
image; set long cache-control on bucket objects and add responsive variants/srcset;
consider deferring gallery image below fold.
Done when: alt text describes content, failed images show retry, rapid clicks behave
like real clicks, and repeat visits reuse cached images.

### 24. PERF-01 — Reduce prefetch, payload, and missing static metadata
Priority: P2. Effort: M.
Problem: each framed page fires ~27 dynamic RSC prefetches (duplicated); no
favicon/robots/sitemap and dotted paths return the HTML app shell; login JS is
255KB compressed (94KB Zod); all 13 client i18n namespaces ship on every page; footer
hydration causes CLS up to 0.15 on mobile chapter.
Work: set `prefetch={false}` or hover-intent on nav/course links; remove duplicate
prefetch wave; add real `app/icon`/favicon, robots.txt, sitemap; filter client message
namespaces per route; lazy-load login schema/Zod or lighter validation; stabilize
footer layout to remove CLS; add loading skeletons where useful.
Done when: learner page makes one request wave without duplicate dynamic SSR, favicon
is a real asset, login bundle is smaller, and mobile CLS < 0.1.

### 25. INFRA-01 — Decide Vercel function region
Priority: P2 (owner decision D6). Effort: S + plan cost.
Problem: functions execute in `iad1` while users are in Thailand and Supabase is in
Singapore; `preferredRegion = 'sin1'` is ignored on the current Hobby plan. Authenticated
TTFB is roughly 0.6–1.3s.
Work: verify plan/project region options; if upgrading is acceptable, move functions
to `sin1` and re-measure; otherwise document the limitation and consider caching/edge
work. Do not claim region optimization while still on `iad1`.
Done when: deployment headers show the chosen region and measured TTFB is recorded.

### 26. COPY-01 — Thai-only copy and error cleanup
Priority: P2. Effort: M (can split into small PRs).
Problem: login helper missing a vowel/typo and mixed English punctuation; raw
`changePassword.nav:changePassword` heading and console error; badges still describe
retired Final Project/practical criteria; teacher Survey shows a submit button while
closed plus `no instrument (read granted, table empty)`; health shows `ok`/`true`;
mission pages use legacy `module`/`self-check` vocabulary; default 404 is English;
generic page titles/description; some raw English DB details and `Immutable` tags.
Work: fix every missing key and Thai string; align badges with 9-chapter CAI flow;
hide/disable closed survey actions; replace raw diagnostics with Thai user copy; add
Thai 404; remove internal slugs from receipts (especially chapter-10 copy); add
per-page metadata; fix print styles and add `<noscript>` notice.
Done when: a copy sweep finds no raw keys, English debug strings, or retired flow
terms on learner/teacher/admin surfaces, and `/change-password` has no console error.

### 27. A11Y-03 — Remaining interaction/accessibility polish
Priority: P2. Effort: S/M.
Work: preserve lesson/gallery position through reload/back-forward; make post-test
radio groups and other forms consistently labelled; improve gallery thumbnail scroll
affordance; audit touch targets at 44px; add focus-visible checks for new controls;
ensure print styles hide sidebar/controls; add error boundary/retry state for failed
RSC navigations; test 200% zoom/text spacing/reduced motion in CI as manual checklist.
Done when: the accessibility checklist and keyboard crawl are green.

### 28. TEST-01 — Add regression gates for the issues above
Priority: P2. Effort: M/L.
Work: add RLS/local write tests for SEC-02/SEC-03 and role sync; browser test for
Pre-Test submit → `/course` and gate-cookie expiry; route crawl asserting zero
`/th|/en` links, no language selector, Thai `lang`, no raw keys/placeholders, no
unexpected 200 invalid keys; admin/teacher role guard tests; attendance validation
and duplicate-row tests; content-integrity checks for numbering/duplicates/truncation;
accessibility keyboard/tab-stop checks; performance budgets for login/progress HTML
and prefetch count; CI job order and failure artifacts documented.
Done when: each fixed bug has a failing test before the fix and the CI suite catches
regressions without production credentials.

### 29. OPS-01 — Monitoring, runbook, and rollout verification
Priority: P2. Effort: S/M.
Work: document migration order and backup before each production change; update
runbook for region/cookies/RLS; verify `/api/health` after deploy; run a restore drill
once per term; add lightweight post-deploy checks for key routes, role doors, count/
XP invariants, and error-rate/log review; record owner sign-offs for D1-D9.
Done when: each remediation PR has a production verification checklist and rollback
note, and the runbook reflects the new behavior.

## Phase 3 — Learning arcade: mini-games (new feature proposal)

Owner request: add fun mini-games that teach chapter content and award game scores.
This section turns the idea into a scoped proposal; no game has been designed or built.

Sequencing: game discovery and paper prototyping (GAME-01) can run in parallel with
Phase 0/1, but do not ship games to production until the Phase 0 security and
data-integrity blockers are fixed. Mini-games stay optional and non-gating, and they
never change Pre-Test, Post-Test, Final Test, Survey, chapter unlocks, or research
exports.

### Design principles

- One clear skill per game, tied to one or two lesson objectives in its chapter.
- A round runs 60–120 seconds with 5–7 items or stages, then a clear result screen.
- Feedback explains why an answer is right or wrong, not only the score.
- Practice mode has no timer; challenge mode adds a gentle timer or streak bonus.
- Players can replay, beat their personal best, and earn stars; low scores are not
  shown publicly.
- Server-authoritative scoring: answer keys stay on the server, never in the browser.
- Mobile, keyboard, touch, reduced-motion, and Thai-only copy are first-class.
- Content stays small and maintainable through reusable templates and owner-reviewed
  seed migrations.

### Four reusable game templates

1. **Order Up** — arrange cards in the correct sequence (drag, tap, or move buttons).
   Good for story structure, storyboard panels, and animation timing.
2. **Slide Doctor** — find the mistake on a mock slide and choose the best fix.
   Good for text, layout, image, chart, diagram, and table troubleshooting.
3. **Quick Match** — match a task to a tool, ribbon tab, shortcut, chart type, or
   SmartArt category, or click a hotspot on a mock ribbon. Timer is optional.
4. **Scenario Branch** — short workplace scenario with two or three decisions and
   feedback after each choice. Good for delivery setup, handouts, export formats, and
   digital-business applications.

### Chapter game concepts (draft menu for owner selection)

| Chapter | Game concept | Template | What the player practices |
|---|---|---|---|
| 1 | Slide Storyline: order an opening, problem, evidence, solution, and close; then spot a weak opening | Order Up | presentation purpose, audience, structure |
| 2 | Storyboard Builder: arrange six storyboard panels and match each panel to its purpose | Order Up / Quick Match | storyboard sequence and planning |
| 3 | Ribbon Rush: click the correct tab, tool, or shortcut for a task (F5, Slide Sorter, Insert Picture, Slide Master) | Quick Match | presentation-program commands |
| 4 | Text Doctor: find overloaded text, weak contrast, poor alignment, or wrong list style and apply the best fix | Slide Doctor | text formatting, bullets, numbering, spacing |
| 5 | Object Fixer: choose crop, Corrections, Picture Layout, Shape Fill, Shape Outline, or arrange order for a scenario | Slide Doctor / Quick Match | pictures, shapes, object editing |
| 6 | Chart Match: pick pie, line, bar, column, or scatter for a data story; fix a missing title, legend, or data label | Quick Match | chart selection and chart elements |
| 7 | Diagram Detective: match a SmartArt category (List, Process, Cycle, Hierarchy, Relationship, Matrix, Pyramid) to a scenario; solve a table merge/split/header puzzle | Quick Match / Slide Doctor | SmartArt and tables |
| 8 | Timing Director: order transitions and animations, choose entrance/emphasis/exit, and build a trigger sequence | Order Up | transitions, animation, timing, triggers |
| 9 | Presentation Day: choose setup, handout, export format (PDF or link), rehearsal, and delivery mode for a digital-business case | Scenario Branch | presentation setup and digital-business delivery |

Optional mixed "boss review" after chapter 9: a short mixed-chapter round for Final
Test preparation. It remains practice only and has no research consequence.

### Recommended MVP

Start with three games that reuse three templates and cover visual, recognizable
topics: Text Doctor (chapter 4), Chart Match (chapter 6), and Timing Director
(chapter 8). If the owner prefers an easier first build, use Ribbon Rush (chapter 3)
or Slide Storyline (chapter 1) instead of one of them. Build and playtest these three
before committing to all nine chapters. Three games are enough to answer the real
question: whether learners enjoy the loop and whether the games reinforce the lessons.

### Scoring, rewards, and XP integration

Keep game scores separate from assessment and research scores.

- Round score: 0–1000 from accuracy (for example 70%), completion (20%), and
  streak/speed (10%; speed is disabled in practice mode). Show stars (1–3) and a
  personal best per game.
- Reward policy needs owner decision D8. Recommended default: a small fixed XP grant
  on the first clear of each game (for example +10 XP), a daily cap (for example
  50 XP), and no XP on replay. Replays may improve the game score only.
- Alternative: game score and optional badges only, no XP, if the owner wants the
  existing XP economy untouched. Either way, rewards must be idempotent and written
  through a server RPC, not from the client.
- Optional Arcade best-score board or weekly class challenge must stay separate from
  the existing XP leaderboard unless the owner approves otherwise.
- Games never modify research tables or research exports. Add a test proving game
  activity cannot change Pre-Test/Post-Test/Final Test/Survey rows or existing XP
  unless the configured reward rule explicitly grants it.

### Placement in the app

- Chapter overview: a clear "play a review game for this chapter" card or section.
- Lesson summary: an optional link to practice the lesson in a game.
- Learner dashboard: a "daily challenge" or "arcade" card; add a nav item only if
  the owner approves.
- Result screen: score, stars, explanation for each item, replay, and back to lesson.
  State plainly that the game is practice and is not counted in exams or research.
- Teacher view (later): a simple game participation/accuracy summary for spotting
  weak topics; it is not a grading tool. Admin: publish/unpublish games, configure
  reward caps, and view basic usage.

### Draft data and security model

- Tables: `ppg_games` (catalog, chapter mapping, template, config, publication),
  `ppg_game_items` (prompts/options/keys, server-only), `ppg_game_attempts`
  (learner, game, mode, server-computed score, accuracy, stars, timestamps), and
  optional `ppg_game_rewards` or ledger events.
- RLS: learners read published games and their own attempts; learners cannot insert
  or update scores directly. A security-definer RPC validates answers, computes the
  score, enforces rate limits and daily XP caps, and writes the attempt/reward in one
  transaction.
- Answer keys never reach the browser before an answer is submitted. Use randomized
  item order where practical and log unusual score patterns for review.
- Content can be seeded as migrations per ADR-0003 or owner-reviewed JSON, with Thai
  copy reviewed by the owner before publication.

### Game tasks

### 30. GAME-01 — Design workshop, prototype, and learner playtest
Priority: P2. Effort: S/M. Depends: D8, D9.
Work: choose three MVP games from the menu, decide scoring/XP policy, build a paper
or Figma prototype, playtest with 5–10 learners for fun and understanding, and write
the final game spec with acceptance criteria.
Done when: the owner signs off the MVP three games, reward caps, and success measures.

### 31. GAME-02 — Game catalog, attempt/reward data model, and RLS
Priority: P2. Effort: M.
Work: migrations for catalog, items, attempts, and rewards; server scoring RPC; RLS
policies; idempotent daily caps; tests for answer-key non-disclosure, no client score
writes, replay without extra XP, and zero impact on research tables.
Done when: local security and scoring tests pass and the migration is ready for a
backed-up production apply.

### 32. GAME-03 — Reusable game engine and three templates
Priority: P2. Effort: M.
Work: shared client shell (intro, round, optional timer, feedback, result, replay)
plus Order Up, Slide Doctor, and Quick Match; keyboard/touch/reduced-motion support;
Thai copy and accessible announcements.
Done when: template tests, keyboard tests, and axe checks pass.

### 33. GAME-04 — Build MVP three games and add entry points
Priority: P2. Effort: M.
Work: build the three chosen games, seed their content, add chapter overview and
dashboard links, result card, personal best, and reward rules; owner content review.
Done when: learners can play all three games end-to-end, replay, and see correct
feedback without extra XP on replay.

### 34. GAME-05 — Complete the chapter roster and optional boss review
Priority: P2. Effort: M/L.
Work: build remaining chapter games, add Scenario Branch if approved, and add the
mixed boss round; ensure every game maps to chapter objectives and difficulty levels.
Done when: every approved chapter has a reviewed game and content owner signs off.

### 35. GAME-06 — Optional arcade board and teacher class summary
Priority: P3. Effort: S/M. Depends: D8.
Work: decide whether to add a separate best-score board; add an optional read-only
teacher participation/accuracy summary; use privacy-safe names/scores.
Done when: owner approves any board or report and it stays separate from XP/research.

### 36. GAME-07 — Game accessibility, anti-cheat, and QA
Priority: P2. Effort: M.
Work: screen-reader/keyboard tests, mobile 320–390 checks, focus/feedback
announcements, rate-limit and score-tamper tests, answer-key non-disclosure, XP
invariant checks (`64110001` must stay at 2300), and route/link crawl tests.
Done when: games pass axe, keyboard, manual accessibility, and adversarial API tests.

### 37. GAME-08 — Class pilot and rollout decision
Priority: P3. Effort: S/M.
Work: run a controlled pilot, collect completion/fun/learning feedback, fix rough
edges, and decide whether to expand rewards, leaderboard, or all nine chapters.
Done when: the owner reviews pilot results and approves the rollout scope.

## Recommended additions by role

### Learner
- Persistent links to Knowledge Mission, Final Test, Survey, and receipts from the
  course map and dashboard; preserve deep links through login (`next` path).
- Resume point for lesson step and gallery slide; clear next-action on completion.
- Answer-review presentation that shows option text, not just letter keys; remove
  duplicate per-item badges and repeated prompts.
- Thai error/not-found states with a back-to-course action; gallery retry state;
  mobile step-index auto-scroll and larger touch targets.
- Decide and communicate retroactive reading-claim policy.
- Arcade mini-games (new feature): optional chapter review games with a relaxed
  practice mode, personal best/stars, short feedback, and a clear note that games are
  practice only and never count in exams or research.

### Teacher
- Search, filter, sort, and lazy-loaded detail tables in `/teacher/progress`.
- Attendance improvements: calendar-aware date validation, explicit chapter picker,
  duplicate-row rejection, behavior-point correction policy, accurate saved/preview
  XP, and a clear no-sessions state.
- Student-management polish: trim validation, demo-account label, consistent dialog
  backdrop behavior, consent visibility, and a quick link to the admin consent flow
  where appropriate.
- Replace stale review queue card; align profile copy and role badge names; fix
  closed-survey state and remove debug text.
- Optional read-only class game summary (completion/accuracy by chapter) for spotting
  weak topics; never a grading or research measure.

### Admin
- Server-side admin role gate and clean Thai 403/denial with no privileged forms in
  the DOM for other roles.
- Complete user management: pagination/search/filter, user picker instead of UUID,
  copyable profile ID, confirmation and inline Thai result for mutations.
- Publication console with active/archived grouping, visible keys/types, chapter key
  support, Thai states, and safe confirmation.
- Provisioning preview/validation/count/confirm/audit for every accepted and rejected
  line; printable handout only after success.
- Audit console with mobile card/scroll layout, Thai action labels, Bangkok timestamps,
  filters/pagination; health page with clean status and explicit access policy;
  audited unset for override; CSP/security headers and API status consistency.
- Mini-game catalog publish/unpublish, reward cap configuration, and basic usage view;
  keep game data separate from research exports.

### Cross-cutting engineering
- Use migrations and backups for every database change; never hand-edit production
  schema. Add RLS write tests and local adversarial tests to the suite.
- Add a Thai 404 and error boundary, per-page metadata, favicon/robots/sitemap, print
  styles, and `<noscript>` fallback.
- Reduce prefetch and bundle payload; cache/serve responsive slide images; fix footer
  CLS; consider Vercel `sin1` region.
- Add an audit/observability checklist to each deploy and a quarterly restore drill.

## Suggested delivery split

1. `fix/security-rls-role-sessions` — tasks 1-5 plus migrations/tests.
2. `fix/auth-cookies-pretest-gate` — task 6 and related browser/unit tests.
3. `feat/learner-mission-final-test` — tasks 7-8, 10, 17 (after D1/D2).
4. `fix/admin-role-guards-users-publication` — tasks 9, 11-12, 15-16, 21.
5. `fix/teacher-progress-attendance` — tasks 13-14 and teacher polish.
6. `fix/accessibility-mobile` — tasks 18-19, 27.
7. `content/chapters-copy-slides` — tasks 20, 23, 26 (with D7 owner review).
8. `perf/assets-region` — tasks 24-25 (after D6).
9. `test/regression-observability` — tasks 28-29.
10. `feat/game-arcade-foundation` — tasks 30-32 (design can start in parallel; ship
    after Phase 0/1, owner decisions D8/D9).
11. `feat/arcade-mvp-games` — tasks 33, 35-36 for the three-game MVP.
12. `feat/arcade-full-curriculum` — tasks 34, 37 after the class pilot is approved.

Do not start Phase 0 or any production migration until the owner confirms D1-D9 and
authorizes the backup + migration window. Verify every change in an isolated worktree,
through CI, and with the production read-only checklist before merge.
