# Learning Arcade MVP design (GAME-01, GAME-02, GAME-04 backend)

Status: backend design and data model implemented on `feat/arcade-mvp`, not deployed.
Owner sign-off is still pending for D7 (content review), D8 (reward policy), and D9
(MVP game scope). Everything below marked provisional is a working default for
review, not an approved decision. Games are optional practice. They do not change
Pre-Test, Post-Test, Final Test, Survey, chapter unlocks, or research exports.

## Scope and game concepts

The MVP uses three reusable templates across three chapters. Each game has six
items, one clear skill focus, and a round aimed at 60 to 120 seconds. The games
stay in practice mode with no timer. Challenge mode is reserved in the schema and
API but uses the same scoring formula in this MVP.

| Game key | Chapter | Template | Concept | Items |
|---|---|---|---|---|
| `chapter-04-text-doctor` | chapter-04 | `slide_doctor` | Spot a weak mock slide and choose the best text fix | 6 |
| `chapter-06-chart-match` | chapter-06 | `quick_match` | Match chart types, tabs, and chart elements to the task | 6 |
| `chapter-08-timing-director` | chapter-08 | `order_up` | Order transition, animation, motion path, and chart animation steps | 6 |

Provisional D9: these three games are the MVP set. The schema also accepts the
`scenario_branch` template value and additional chapter games so later phases can
add them without another table change.

### Content sources

Thai copy in the seed migration comes from the shipped chapter 4, 6, and 8 lesson
content, Knowledge Mission questions, and mini-checks. Mock slide lines and
ordering prompts are written against those lessons without adding new factual
claims. Explanations are Thai and are drawn from the lesson explanations or
written to match them.

- Text Doctor items cover overflow text in a box, steps shown as bullets instead
  of numbered steps, over-emphasis, noisy slide decoration, text boxes outside
  layout placeholders, and hiding a slide that is kept for later.
- Chart Match items reuse the chapter 6 Knowledge Mission bank: chart purpose,
  column chart for comparing categories, starting from Insert then Chart, typing
  data in the data sheet, the Chart Design tab, and the Format tab for Shape
  Fill, Shape Outline, and Shape Effects.
- Timing Director items use chapter 8 lesson steps: applying a transition,
  choosing transition sound, adding animation, setting animation timing, drawing a
  custom motion path, and setting Chart Animation by series.

D7 content review remains pending. The owner or advisor must still approve the
Thai wording, the mock slide lines, and the explanations before production
publication. Seed content lives in
`supabase/migrations/20261225000200_learning_arcade_mvp_content.sql`.

## Item and template schemas

Each row in `ppg_game_items` has `prompt_th`, `payload jsonb`,
`check_answer_key text`, and `explanation_th text`. The start RPC returns
`order_index`, `prompt_th`, and `payload` only. It never returns
`check_answer_key` or `explanation_th`.

`slide_doctor` payload:

```json
{
  "slide": {
    "title_th": "string",
    "lines": ["string"]
  },
  "options": [
    { "key": "a", "text_th": "string" },
    { "key": "b", "text_th": "string" },
    { "key": "c", "text_th": "string" }
  ]
}
```

Answer: the selected option key (`a`, `b`, or `c`). `check_answer_key` stores that
key.

`quick_match` and `scenario_branch` payload:

```json
{
  "options": [
    { "key": "a", "text_th": "string" },
    { "key": "b", "text_th": "string" },
    { "key": "c", "text_th": "string" }
  ]
}
```

Answer: the selected option key. `check_answer_key` stores that key.

`order_up` payload:

```json
{
  "cards": [
    { "key": "c", "text_th": "string" },
    { "key": "a", "text_th": "string" },
    { "key": "d", "text_th": "string" },
    { "key": "b", "text_th": "string" }
  ]
}
```

The payload `cards` array is the non-answer presentation order, so a player cannot
read the answer from the start response. Card keys are unique within an item.
Answer: a comma-joined ordered key list with no spaces, for example `a,b,c,d`.
`check_answer_key` stores the canonical order. `lib/games.ts` exports
`formatOrderAnswer` and `parseOrderAnswer` for the same contract.

## Scoring

Scoring is server-side only in `ppg_game_submit`. The submit RPC requires every
item to be answered, so `completion` is always 1 on a valid submission.

- `accuracy = correct_count / total_items`
- `completion = answered_count / total_items` (1 after validation)
- `streak_ratio = longest_streak / total_items`
- `longest_streak` is the longest run of consecutive correct items in
  `order_index` order.
- `score = round(1000 * (0.7 * accuracy + 0.2 * completion + 0.1 * streak_ratio))`
- Stars: 3 when score is at least 900, 2 when at least 700, otherwise 1.
- Passed or cleared: score is at least 600.
- No speed term in MVP scoring. `duration_ms` is optional display data and never
  affects score or rewards.

With six items, the pass boundary is exact: three correct answers at the start
produce 600 (1 star, cleared). Five correct answers with a five-item streak
produce 867 (2 stars). A six-item perfect run produces 1000 (3 stars). Accuracy
is stored and returned rounded to four decimal places.

## Reward policy (provisional D8)

Game scores stay separate from exam and research scores. Rewards use the existing
XP ledger, with no new currency.

- First clear of each game awards +10 XP. A clear is a submitted attempt with
  score at least 600.
- Replays, failed attempts, and duplicate submits award 0 XP.
- Daily cap is 50 XP per learner, counted on the Asia/Bangkok calendar day using
  the ledger row `created_at`.
- The ledger row uses `event_type = 'game_clear'`, `event_ref = game_key`, and
  `amount = 10`. The existing ledger primary key
  `(learner_id, event_type, event_ref)` prevents a second first-clear row.
- The existing XP summary and leaderboard sum the whole ledger, so they include
  `game_clear` rows without code changes.
- `ppg_research_export` reads Pre-Test, Final Test, chapter tests, Knowledge
  Missions, Survey, and legacy rubric tables. It does not read
  `ppg_xp_ledger` or `ppg_game_attempts`, so game activity cannot enter research
  exports.

The ledger event list keeps every existing type and adds `game_clear`.

D8 remains open. Alternatives are game score and badges only, or a separate
Arcade board. None of those are built in this backend slice. If the owner rejects
XP rewards, disable the reward branch or set the cap to 0 in a follow-up
migration; the attempt records and score contract stay unchanged.

## Data model and RLS

### Tables

`ppg_games`

- `game_key text primary key`, key format `a-z0-9-`
- `chapter_key`, `template`, `title_th`, `description_th`
- `publication_state` in `draft`, `published`, `archived`
- `order_index`, `config jsonb` (object), `created_at`, `updated_at`
- Checks enforce key shapes, template values, publication values, non-empty Thai
  title and description.

`ppg_game_items`

- Primary key `(game_key, order_index)`, `game_key` cascades on delete
- `prompt_th`, `payload jsonb`, `check_answer_key`, `explanation_th`
- `order_index` is 1 to 50. Payload must be a JSON object.

`ppg_game_attempts`

- `id uuid primary key default gen_random_uuid()`
- `learner_id` references `auth.users`, `game_key` references `ppg_games`
- `mode` in `practice`, `challenge`
- `score` 0 to 1000, `accuracy` 0 to 1, `correct_count`, `total_items`,
  `longest_streak`, `stars` 1 to 3, `duration_ms` null or at least 0
- `created_at` default now
- Indexes on `(learner_id, game_key, created_at desc)` and
  `(game_key, created_at desc)`

### Privileges and policies

- `ppg_games`: RLS enabled. Authenticated roles may select only published rows
  while `ppg_caller_role()` is learner, teacher, or admin. No insert, update, or
  delete policy. Direct writes are revoked from anon/authenticated and advisory
  roles. Content is seeded by migration or managed with `service_role`.
- `ppg_game_items`: RLS enabled with no policy. Select and write privileges are
  revoked from public, anon, authenticated, and advisory roles. Only the
  security-definer RPCs and `service_role` read it.
- `ppg_game_attempts`: RLS enabled. Learners may select their own rows. Teacher
  and admin may select rows for a future summary view. No write policy. Direct
  insert, update, and delete are revoked from client roles.
- `ppg_caller_role()` is used in every policy and RPC, so a revoked session
  resolves to `none` and sees no rows.

The RPCs are `security definer` with `set search_path = public, auth`. Execute
is revoked from public, anon, authenticator, and supabase_auth_admin and granted
to authenticated and service_role. The internal daily-XP helper is not callable
by client roles.

## RPC contracts for the UI

All status tokens are lowercase strings. Failures never include raw database
errors.

### `ppg_game_start(p_game_key text) returns jsonb`

Success:

```json
{
  "status": "ok",
  "game": {
    "game_key": "string",
    "chapter_key": "string",
    "template": "slide_doctor | quick_match | order_up | scenario_branch",
    "title_th": "string",
    "description_th": "string"
  },
  "items": [
    {
      "order_index": 1,
      "prompt_th": "string",
      "payload": {}
    }
  ],
  "best": { "score": 0, "stars": 0 },
  "attempts": 0,
  "reward": {
    "xp_per_clear": 10,
    "daily_cap": 50,
    "daily_xp": 0,
    "cleared": false
  }
}
```

`best` is `{score: 0, stars: 0}` when the learner has no attempts for that game.
`attempts` is the learner's attempt count for that game. `daily_xp` is the
learner's game_clear XP already granted today in Asia/Bangkok. `cleared` means a
`game_clear` ledger row exists for this game.

Failure shapes: `{ "status": "unauthorized", "detail": "unauthorized" }`,
`{ "status": "denied", "detail": "forbidden" | "gate_closed" }`,
`{ "status": "invalid_input", "detail": "invalid_game_key" }`,
`{ "status": "not_found", "detail": "game_not_found" | "game_empty" }`.

Teacher and admin callers, revoked sessions, and ungated learners are denied with
403. Draft and archived games return `not_found`, the same as a missing key.

### `ppg_game_submit(p_game_key text, p_answers jsonb, p_mode text default 'practice', p_duration_ms integer default null) returns jsonb`

`p_answers` is a JSON object, never an array or JSON string. Keys are item
`order_index` values as strings (`"1"`, `"2"`). Values are answer strings: the
option key for choice templates, or the comma-joined card key order for
`order_up`.

Success:

```json
{
  "ok": true,
  "score": 1000,
  "accuracy": 1,
  "stars": 3,
  "correct_count": 6,
  "total_items": 6,
  "longest_streak": 6,
  "passed": true,
  "feedback": [
    {
      "order_index": 1,
      "correct": true,
      "correct_answer": "b",
      "explanation_th": "string"
    }
  ],
  "best": {
    "score": 1000,
    "stars": 3,
    "is_personal_best": true
  },
  "reward": {
    "xp_awarded": 10,
    "daily_xp": 10,
    "daily_cap": 50,
    "reason": "first_clear"
  }
}
```

`feedback.correct_answer` is the option key for choice templates and the
canonical comma order for `order_up`. The UI can map a choice key back to the
option text from the start payload. `is_personal_best` is true only when the
attempt beats the prior best, or is the first attempt.

`reward.reason` values:

- `first_clear`: passed, no prior clear row, and today's game XP plus 10 is at
  most 50. `xp_awarded` is 10 and `daily_xp` includes the new grant.
- `replay`: passed, but a prior clear row exists for this game, or an insert
  conflict occurred. `xp_awarded` is 0.
- `daily_cap`: passed, not cleared before, but today's game XP plus 10 would
  exceed 50. `xp_awarded` is 0.
- `not_cleared`: score below 600. `xp_awarded` is 0.

Failure shape:

```json
{
  "ok": false,
  "status": "unauthorized | denied | invalid_input | not_found | error",
  "detail": "stable token"
}
```

Stable detail tokens: `unauthorized`, `forbidden`, `gate_closed`,
`invalid_game_key`, `invalid_mode`, `invalid_duration`, `invalid_answers`,
`incomplete_answers`, `unknown_answers`, `invalid_answer_format`,
`game_not_found`, `game_empty`, `unsupported_template`, `error`.

Validation rules:

- Active learner session plus the consent and Pre-Test gate.
- Mode is `practice` or `challenge`.
- `duration_ms` is null or not negative.
- Answers are a JSON object with exactly the game's item keys. Missing keys return
  `incomplete_answers`; extra keys return `unknown_answers`.
- Each answer value is a non-empty string of at most 512 characters.
- Choice answers must match an option key in the item payload.
- Order answers must contain each card key exactly once with no empty or unknown
  tokens.
- Client-supplied scores do not exist in the signature and are ignored.

Concurrency: the submit RPC takes a transaction advisory lock keyed by learner and
game before reading the prior best and writing the attempt and reward. The
attempt insert and ledger insert happen in one transaction.

## Library and API surface

`lib/games.ts` (pure, client-safe):

- Template, mode, MVP game key, and reward contract constants
- `gameStarsForScore`, `gamePassed`, `gameResultBand`
- `formatOrderAnswer`, `parseOrderAnswer`, `isGameKey`
- Payload and result types for start and submit responses
- `gameChoiceOptions`, `gameOrderCards` payload extractors

`lib/sup/games.ts` (server only, session client):

- `readGameStart(gameKey)` calls `ppg_game_start` and returns `GameStartResult`
- `submitGame({ gameKey, answers, mode, durationMs })` calls `ppg_game_submit`
  and returns `GameSubmitResult`
- Both validate input shape, check for a session, log upstream errors with
  `logUpstreamError`, and return stable status and detail tokens

`app/api/games/submit/route.ts`:

- `POST` only, `force-dynamic`
- Calls `rejectCrossOrigin` first (403 `origin_not_allowed`)
- Validates strict JSON body with Zod: `game_key`, `answers` string map,
  optional `mode`, optional non-negative int4-range `duration_ms`
- Malformed bodies return 400 `{ ok: false, detail: "invalid_input" }`
- Maps result status to HTTP: 400 invalid input, 401 unauthorized, 403 denied,
  404 not found, 409 conflict (reserved), 429 rate limited (reserved), 503
  not-configured, 500 error
- Responses use `jsonNoStore` with `private, no-store`
- No raw upstream message reaches the client

Rate limiting is reserved in the status map and not enabled in this slice. GAME-07
covers adversarial pace and abuse checks along with the rest of anti-cheat QA.
The transaction advisory lock prevents duplicate reward races.

## Accessibility and anti-cheat rules

UI implementation belongs to GAME-03 and GAME-04 follow-up work. These rules are
part of the contract:

- All controls work by keyboard and touch. Order Up provides move up and move down
  buttons, not only drag and drop.
- Feedback uses `aria-live` announcements and keeps focus in a predictable place
  after each answer and after submit.
- Motion respects `prefers-reduced-motion`. Feedback never relies on color alone.
- Thai-only copy, with answer text and explanation text shown after submit.
- The result screen states that the game is practice and does not count toward
  exams or research.
- Answer keys and explanations are never sent in the start payload. Direct table
  reads of `ppg_game_items` are denied.
- Client scores are ignored. The server recomputes correctness, score, stars,
  streak, and reward.
- Malformed or tampered answers return stable 400 errors instead of exceptions.
- Low scores are not shown publicly. Personal best is visible only to the learner
  through the start and submit payloads.
- Replays improve the personal best only. XP is idempotent per game and capped per
  day.

## Entry points for the UI follow-up

The backend exposes the data needed for both entry points; no pages, layouts, or
message files changed in this slice.

- Chapter overview: show a game card for chapters 4, 6, and 8 when a published
  game exists for the chapter. The card can call `readGameStart` from a server
  component or show the game summary from the catalog.
- Learner dashboard: show an Arcade or daily challenge card. It should list the
  three games and show `daily_xp` against the 50 XP cap from the start payload.
- Result screen: score, stars, pass state, per-item feedback with explanation,
  reward outcome, replay button, and a link back to the lesson or chapter.
- Teacher and admin views (GAME-06, not built): attempts are readable by staff via
  RLS for a future participation and accuracy summary. No grading semantics
  attach to game attempts.

## Success metrics

The backend supports measurement for a later pilot decision:

- Completion rate: share of started games with a submitted attempt.
- Clear rate: share of submitted attempts with score at least 600.
- Replay rate and personal-best improvement rate per learner.
- First-time clear conversion and daily cap reach.
- Item difficulty: per-item correct rate from feedback in a future reporting
  query (attempts currently store aggregate scores; item-level logs are not
  stored in this slice).
- Learner feedback on fun and perceived learning from a small pilot, as described
  in GAME-01 and GAME-08.

No public Arcade board, badges, or weekly challenge are included. Any such feature
needs owner approval under D8 or GAME-06.

## Open decisions and assumptions

- D7: owner or advisor review of the seeded Thai game copy, mock slides, and
  explanations is pending. Do not publish the games to production before this
  review.
- D8: XP reward policy is provisional. The current defaults are +10 XP on first
  clear, 50 XP daily cap in Asia/Bangkok, no XP on replay, and no public board.
- D9: the MVP three-game scope is provisional. The owner may swap one game for
  Ribbon Rush or Slide Storyline before implementation ships to learners.
- No production deploy or production migration apply is part of this task. A
  backed-up production apply remains required before rollout.
- Research exports are unchanged and do not read the XP ledger or game attempts.
