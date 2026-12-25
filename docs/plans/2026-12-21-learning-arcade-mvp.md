# Learning Arcade MVP design (GAME-01, GAME-02, GAME-04 backend)

Status: backend design and data model implemented on `feat/arcade-interactive-backend`,
with the interactive mini-game redesign after owner feedback. Not deployed.
Owner sign-off is still pending for D7 (content review), D8 (reward policy), and
D9 (MVP game scope). Everything below marked provisional is a working default for
review, not an approved decision. Games are optional practice. They do not change
Pre-Test, Post-Test, Final Test, Survey, chapter unlocks, or research exports.

Publication gate (D7): the content migration seeds all three games as
`publication_state = 'draft'` so applying migrations never exposes unreviewed
content. Local development/tests publish the three keys in `supabase/seed.sql`
only. Production publication requires a separate owner-approved migration or
admin step after D7 content review and D8/D9 sign-off.

Game Feel backend upgrade: additive migration
`supabase/migrations/20261226000100_arcade_gamefeel.sql` adds the immediate
per-item check RPC (`ppg_game_check_item`) and per-caller cabinet statistics on
`ppg_game_catalog`. Local migrations total 56 files. Neither change writes
attempts or the XP ledger.

## Scope and game concepts

The MVP uses three reusable interactive templates across three chapters. Each
game has six items, one clear skill focus, and a round aimed at 60 to 120 seconds.
The games stay in practice mode with no timer. Challenge mode is reserved in the
schema and API but uses the same scoring formula in this MVP.

| Game key | Chapter | Template | Concept | Items |
|---|---|---|---|---|
| `chapter-04-text-doctor` | chapter-04 | `slide_clinic` | Drag or tap tools onto problem zones on a mock slide | 6 |
| `chapter-06-chart-match` | chapter-06 | `chart_lab` | Choose a chart type and toggle chart elements with a live preview | 6 |
| `chapter-08-timing-director` | chapter-08 | `stage_cue` | Place cue cards on timeline slots and press Play for a preview | 6 |

Provisional D9: these three games are the MVP set. The schema accepts
`slide_clinic`, `chart_lab`, `stage_cue`, and `scenario_branch`; the catalog and
UI only surface the first three, and `scenario_branch` stays hidden until its
player exists.

### Content sources

Thai copy in the seed migration is grounded in the shipped chapter 4, 6, and 8
lesson content, Knowledge Mission questions, and mini-checks. Mock slides, data
stories, scenes, and explanations are written against those lessons without
adding new factual claims. Explanations are Thai and are drawn from the lesson
explanations or written to match them.

- Slide Clinic items cover overflow text in a box, ordered steps shown as bullets,
  over-emphasis, noisy slide decoration, text boxes outside layout placeholders,
  hidden slides, columns, line spacing, text alignment, and text direction.
  Items 3 and 6 use distinct scenarios and wording, and the Stacked text-direction
  label spells out that it places text vertically.
- Chart Lab items use chapter 6 lesson content: chart choice for a trend over
  time, parts of a whole, category comparison, and paired data, plus the chart
  elements the audience needs. One item allows no extra elements at all. Every
  story states which elements are required and which are omitted, and item 5
  describes only the trend goal without naming the chart type. Each payload also
  carries Thai preview labels (`title_th`, `axis_x_th`, `axis_y_th`,
  `legend_th`) so the live preview does not fall back to the chart type or a
  generic category/value label. Pie items never require `axis_titles`.
- Stage Cue items use chapter 8 lesson content: transition effects and timing,
  entrance/emphasis/exit animations, motion paths and triggers, chart animation,
  SmartArt animation, and multimedia-triggered effects. Every cue option is an
  animation, transition, or trigger effect whose label matches its `effect`
  enum; procedural click steps are not used as cue cards. Each slot names the
  scene object it animates through `object_key`, and each item is solvable from
  its slot labels and exact answers, so the explanation matches the answer.
  Item 5 has one coherent SmartArt task (Wipe entrance, One by One, Emphasis)
  instead of the earlier pair of mutually exclusive SmartArt options.

D7 content review remains pending. The owner or advisor must still approve the
Thai wording, the mock content, and the explanations before production
publication. Seed content lives in
`supabase/migrations/20261225000200_learning_arcade_mvp_content.sql` and is
seeded as draft; see the publication gate above. `scripts/validate-content.py`
validates the game catalog, item copy, nested payload JSON, template payload
shapes, and canonical answer keys in replay and live modes.

## Item and template schemas

Each row in `ppg_game_items` has `prompt_th`, `payload jsonb`,
`check_answer_key text`, and `explanation_th text`. The start RPC returns
`order_index`, `prompt_th`, and `payload` only. It never returns
`check_answer_key` or `explanation_th`. Each payload carries `kind` equal to its
template name and no answer keys or explanations.

### `slide_clinic`

```json
{
  "kind": "slide_clinic",
  "slide": {
    "title_th": "string",
    "lines": ["string", "string"]
  },
  "zones": [
    { "key": "z1", "label_th": "string" },
    { "key": "z2", "label_th": "string" }
  ],
  "tools": [
    { "key": "a", "label_th": "string" },
    { "key": "b", "label_th": "string" },
    { "key": "c", "label_th": "string" },
    { "key": "d", "label_th": "string" },
    { "key": "e", "label_th": "string" }
  ]
}
```

Each item uses two zones and four or five tools with unique lowercase Latin
keys. Slide lines are capped at 20. The player drags or taps a tool onto each
zone. The canonical answer is `z1=<tool>|z2=<tool>`, sorted by zone key, for
example `z1=c|z2=e`. `check_answer_key` stores that string.

### `chart_lab`

```json
{
  "kind": "chart_lab",
  "story_th": "string",
  "title_th": "string",
  "axis_x_th": "string",
  "axis_y_th": "string",
  "legend_th": "string",
  "data": {
    "labels": ["string"],
    "values": [120, 180, 260]
  },
  "chartOptions": [
    { "key": "pie", "label_th": "string" },
    { "key": "column", "label_th": "string" },
    { "key": "line", "label_th": "string" },
    { "key": "scatter", "label_th": "string" }
  ],
  "elementOptions": [
    { "key": "title", "label_th": "string" },
    { "key": "legend", "label_th": "string" },
    { "key": "data_labels", "label_th": "string" },
    { "key": "axis_titles", "label_th": "string" }
  ]
}
```

`story_th`, `title_th`, `axis_x_th`, `axis_y_th`, and `legend_th` are required
non-empty strings. The four preview labels are client-safe text shown by the
live chart preview; they must describe the data (not the chart type) and must
not hint at the answer. `data.labels` and `data.values` have the same length,
and every value is a finite number. Scatter data may use index x values 1..N.
The player picks one chart type and toggles elements while a live preview
updates. The canonical answer is
`type=<chartKey>|elements=<sorted element keys joined with +>`. Elements may be
empty, for example `type=line|elements=`. Element keys are sorted
lexicographically, for example
`type=pie|elements=data_labels+legend+title`.

### `stage_cue`

```json
{
  "kind": "stage_cue",
  "scene": {
    "title_th": "string",
    "objects": [
      { "key": "obj1", "label_th": "string" },
      { "key": "obj2", "label_th": "string" },
      { "key": "obj3", "label_th": "string" }
    ]
  },
  "slots": [
    { "key": "s1", "label_th": "string", "object_key": "obj1" },
    { "key": "s2", "label_th": "string", "object_key": "obj2" },
    { "key": "s3", "label_th": "string", "object_key": "obj3" }
  ],
  "cueOptions": [
    { "key": "fade_in", "label_th": "string", "effect": "fade" },
    { "key": "slide_in", "label_th": "string", "effect": "slide" },
    { "key": "pulse", "label_th": "string", "effect": "pulse" },
    { "key": "exit_zoom", "label_th": "string", "effect": "exit" },
    { "key": "pop_in", "label_th": "string", "effect": "pop" }
  ]
}
```

Each item uses three slots and four or five cue options. Each slot has a
required `object_key` that must match one of `scene.objects[].key`; Play Preview
animates that object with the assigned cue's `effect`. Cue keys are lowercase
Latin letters, digits, or underscores. `effect` is one of `fade`, `slide`,
`zoom`, `pop`, `pulse`, or `exit`; the cue label must describe an animation,
transition, or trigger effect in that category. The player places cue cards on
the timeline slots and presses Play for a preview. The canonical answer is
`s1=<cue>|s2=<cue>|s3=<cue>`, sorted by slot key, for example
`s1=fade_in|s2=pulse|s3=exit_zoom`.

### Answer formats and preview UI

All templates submit answers at the end through the existing `/api/games/submit`
endpoint. The Game Feel upgrade adds an immediate per-item check through
`POST /api/games/check` (`ppg_game_check_item`) for the HUD. The check is
read-only and reveals the submitted item's canonical answer and explanation;
the final score, stars, streak, attempt and reward still come only from
`ppg_game_submit`. The server validates the per-template answer syntax before
exact-match comparison with `check_answer_key`:

- `slide_clinic`: `^z[1-9][0-9]*=[a-z0-9_]+(\|z[1-9][0-9]*=[a-z0-9_]+)*$`
- `chart_lab`: `^type=[a-z0-9_]+\|elements=([a-z0-9_]+(\+[a-z0-9_]+)*)?$`
- `stage_cue`: `^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$`

Invalid syntax returns `invalid_answer_format`; a valid string that does not
match the key is scored as incorrect. `lib/games.ts` exports
`gameAnswerSyntaxValid`, the format and parse helpers for each template, and
payload guards. The preview is client-side only: chart type and element toggles
render a live chart preview, and stage cue cards animate with the mapped CSS
effect when Play is pressed. The preview never reveals or evaluates correctness.

## Scoring

Scoring is server-side only in `ppg_game_submit`. The submit RPC validates each
answer's template syntax before exact-match comparison, and requires every item
to be answered, so `completion` is always 1 on a valid submission.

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

The pure helper `gameScoreForProgress({ correctCount, totalItems, answeredCount,
longestStreak })` in `lib/games.ts` projects the same formula for the HUD:
`round(1000 * (0.7 * correct/total + 0.2 * answered/total + 0.1 * longest/total))`.
The server hard-codes `completion = 1`; the HUD uses `answered/total` during
play, and both agree once every item is answered. It uses exact integer
arithmetic with half-up rounding (matching Postgres `round(numeric)` on
non-negative values), clamps answered to `0..total`, correct to
`0..answered`, and longest streak to `0..correct`, and returns an integer
`0..1000`. Known server outputs are covered in unit tests: 6/6 with a 6-streak
gives 1000, 0/6 answered gives 200, 3/6 with a 3-streak gives 600, 5/6 with a
5-streak gives 867, and 3/6 with a 1-streak gives 567.

`gameWrongPlaceholderAnswer(template, payload)` builds a syntactically valid
canonical wrong answer for an unsubmitted item when Challenge mode auto-finishes
on timeout or heartbreak. It uses the payload's real keys: slide_clinic uses
the payload's zone keys (`z1=__wrong|z2=__wrong`), chart_lab emits
`type=__wrong|elements=` (empty element list), and stage_cue uses the payload's
slot keys (`s1=__wrong|s2=__wrong|s3=__wrong`). The sentinel `__wrong` is
replaced with `__wrong_1`, `__wrong_2`, and so on if a payload's option keys
already contain it, so the placeholder cannot equal a real canonical answer.
Malformed payloads and unsupported templates return `null`.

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

Post-submit review shows each item's correct answer and explanation. A learner
can submit once, read that feedback, then replay and clear for the first-clear
+10 XP. The current backend keeps this behavior because the reward policy is
still provisional. If the owner wants to prevent this farming path, the options
are to withhold answers and explanations until after the XP-bearing attempt is
settled, or to grant first-clear XP only when the first attempt passes. Changing
either rule needs an owner D8 decision and a follow-up change to the submit RPC
and UI.

## Availability, publication, and chapter gating

A game is available only when all of these hold:

- the caller is an active gated learner (`ppg_learner_gated`) for play/learner
  reads, or active teacher/admin for the catalog read;
- the `ppg_games` row is `publication_state = 'published'`;
- its chapter module exists in `ppg_modules` with
  `publication_state = 'published'`;
- the chapter's course in `ppg_courses` has `is_active = true`.

This mirrors the chapter test gate in `ppg_chapter_test_state` and the course
publication rule, but game practice is independent of chapter unlock: a locked
chapter's game stays playable once the learner is gated. Any unavailable game
(draft/archived game, draft/archived chapter, inactive course, or missing key)
answers `not_found` / `game_not_found` so unpublished content is indistinguishable
from missing content. The availability rule lives in the security-definer helper
`ppg_game_catalog_available(game_key)`, used by the RPCs and the `ppg_games_select`
RLS policy; `ppg_game_catalog(p_chapter_key)` implements the catalog read and
`ppg_game_check_item(p_game_key, p_order_index, p_answer)` applies the same
availability rule plus learner-role/gate checks before checking one item.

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
- Indexes on `(learner_id, game_key, created_at desc)`,
  `(learner_id, created_at desc)` (rate-limit throttle), and
  `(game_key, created_at desc)`

### Privileges and policies

- `ppg_games`: RLS enabled. Authenticated roles may select a row only when the
  game is published, its chapter is published, its course is active
  (`ppg_game_catalog_available`), and the caller is a gated learner or
  teacher/admin. No insert, update, or delete policy. Direct writes are revoked
  from anon/authenticated and advisory roles. Content is seeded by migration or
  managed with `service_role`; migrations seed draft rows and local dev
  publishes via `supabase/seed.sql` only.
- `ppg_game_items`: RLS enabled with no policy. Select and write privileges are
  revoked from public, anon, authenticated, and advisory roles. Only the
  security-definer RPCs and `service_role` read it.
- `ppg_game_attempts`: RLS enabled. Learners may select their own rows. Teacher
  and admin may select rows for a future summary view. No write policy. Direct
  insert, update, and delete are revoked from client roles.
- `ppg_caller_role()` is used in every policy and RPC, so a revoked session
  resolves to `none` and sees no rows.

The RPCs and `ppg_game_catalog` are `security definer` with
`set search_path = public, auth`. Execute on the five arcade RPCs
(`ppg_game_catalog_available`, `ppg_game_catalog`, `ppg_game_start`,
`ppg_game_submit`, `ppg_game_check_item`) is revoked from public, anon,
authenticator, supabase_auth_admin, and service_role, and granted to
authenticated only. service_role does not receive an execute grant because it
cannot satisfy the caller-role and gate predicates (`auth.uid()` is null). The
internal daily-XP helper `ppg_game_daily_xp` remains service_role-only and is
not callable by authenticated or anon roles.

## RPC contracts for the UI

All status tokens are lowercase strings. Failures never include raw database
errors.

### `ppg_game_catalog(p_chapter_key text default null) returns table (...)`

Returns rows ordered by `order_index asc, game_key asc`. `p_chapter_key` is
null for the full catalog or `chapter-NN` for one chapter. The availability
predicate and caller-role/gate filtering are unchanged from the MVP schema.

Row shape (live RPC always returns all eight fields):

```json
{
  "game_key": "chapter-04-text-doctor",
  "chapter_key": "chapter-04",
  "template": "slide_clinic",
  "title_th": "string",
  "description_th": "string",
  "best": { "score": 0, "stars": 0 },
  "attempts": 0,
  "cleared": false
}
```

Stats are scoped to the calling learner (`auth.uid()`):

- `best`: `{score, stars}` for the learner's best attempt on that game, ordered
  by `score desc, created_at asc, id asc`. No attempts gives `{score: 0, stars: 0}`.
- `attempts`: the learner's attempt count for that game.
- `cleared`: true when a `game_clear` XP ledger row exists for the learner and
  game.

Teacher and admin calls receive neutral zero stats (`best {score: 0, stars: 0}`,
`attempts: 0`, `cleared: false`). No learner's statistics are ever computed for
or returned to another caller. `lib/sup/gameCatalog.ts` validates these stats
when present and preserves the original five fields; stats fields are optional
in the TypeScript row type only so existing fixtures and call sites without stats
keep working.

Failure modes are the existing catalog ones: non-array upstream payloads are
logged as `error`, a forbidden execute error maps to `denied` / `forbidden`,
missing configuration to `not-configured`, and no session to `unauthorized`.

### `ppg_game_start(p_game_key text) returns jsonb`

Success:

```json
{
  "status": "ok",
  "game": {
    "game_key": "string",
    "chapter_key": "string",
    "template": "slide_clinic | chart_lab | stage_cue | scenario_branch",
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
403. Draft/archived games, draft/archived chapters, and inactive courses return
`not_found` (`game_not_found`), the same as a missing key. Chapter unlock is not
required.

### `ppg_game_submit(p_game_key text, p_answers jsonb, p_mode text default 'practice', p_duration_ms integer default null) returns jsonb`

`p_answers` is a JSON object, never an array or JSON string. Keys are item
`order_index` values as strings (`"1"`, `"2"`). Values are canonical answer
strings for the game template, as defined above.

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
      "correct_answer": "z1=c|z2=e",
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

`feedback.correct_answer` uses the template's canonical answer string. The UI
can map tool, chart, element, slot, and cue keys back to the labels from the
start payload. `is_personal_best` is true only when the attempt beats the prior
best, or is the first attempt.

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
  "status": "unauthorized | denied | invalid_input | not_found | too_many_requests | error",
  "detail": "stable token"
}
```

Stable detail tokens: `unauthorized`, `forbidden`, `gate_closed`,
`invalid_game_key`, `invalid_mode`, `invalid_duration`, `invalid_answers`,
`incomplete_answers`, `unknown_answers`, `invalid_answer_format`,
`game_not_found`, `game_empty`, `unsupported_template`, `rate_limited`, `error`.

Validation rules:

- Active learner session plus the consent and Pre-Test gate.
- Playable game: published game + published chapter + active course (independent
  of chapter unlock).
- Mode is `practice` or `challenge`.
- `duration_ms` is null or not negative.
- Answers are a JSON object capped at 50 keys before any key/item scan; more keys
  return `invalid_answers`.
- Each answer value is a non-empty string of at most 512 characters (trimmed
  whitespace still counts as empty) with no C0 control characters or DEL.
  Malformed values return `invalid_answer_format` before scoring.
- Answers contain exactly the game's item keys. Missing keys return
  `incomplete_answers`; extra keys return `unknown_answers`.
- Each answer must match the template's canonical syntax regex before it is
  compared with `check_answer_key`; an invalid format returns
  `invalid_answer_format`, and a valid string that differs from the key is scored
  as incorrect. `scenario_branch` still returns `unsupported_template`.
- Client-supplied scores do not exist in the signature and are ignored.

Rate limiting and concurrency:

- Per-learner submission throttle: at most 30 accepted attempts per rolling
  60 seconds, checked from `ppg_game_attempts.created_at` and returning
  `too_many_requests` / `rate_limited` (HTTP 429). The check runs under the
  learner advisory lock so concurrent calls agree.
- The submit RPC takes a transaction advisory lock keyed by learner only
  (`ppg_game_submit:learner:<uuid>`) before the rate-limit read, prior-best read,
  daily XP read, attempt insert, and reward insert. This serializes submissions
  across different games too, so concurrent submits cannot jointly exceed the
  50 XP/day cap. The attempt insert and ledger insert happen in one transaction.
- True two-session concurrency is exercised where the local stack is available;
  hermetic seam checks also use an advisory-lock holder session.

### `ppg_game_check_item(p_game_key text, p_order_index integer, p_answer text) returns jsonb`

Immediate per-item check for the learner HUD (Game Feel upgrade, migration
`20261226000100_arcade_gamefeel.sql`). Security definer, stable, `search_path =
public, auth`; execute is granted to authenticated only, with public, anon,
authenticator, supabase_auth_admin and service_role revoked.

Success:

```json
{
  "ok": true,
  "correct": true,
  "correct_answer": "type=line|elements=axis_titles+title",
  "explanation_th": "string"
}
```

`correct_answer` is the submitted item's canonical answer key and
`explanation_th` is its Thai explanation. Only the item just checked is
returned; the start payload is unchanged and still carries no answer keys or
explanations.

Failure shape: `{ "ok": false, "status": "unauthorized | denied | invalid_input |
not_found | error", "detail": "stable token" }`.

| Condition | status | detail |
|---|---|---|
| Subject-less caller | `unauthorized` | `unauthorized` |
| Teacher, admin, revoked session | `denied` | `forbidden` |
| Ungated learner (consent or Pre-Test missing) | `denied` | `gate_closed` |
| Malformed game key | `invalid_input` | `invalid_game_key` |
| `p_order_index` null or outside 1..50 | `invalid_input` | `invalid_item` |
| Answer null, blank, over 512 characters, control characters, or wrong template syntax | `invalid_input` | `invalid_answer_format` |
| Draft/archived/missing game, draft/archived chapter, inactive course | `not_found` | `game_not_found` |
| Valid game with no items | `not_found` | `game_empty` |
| Valid order range but no item at that index | `not_found` | `invalid_item` |
| `scenario_branch` or other unsupported template | `error` | `unsupported_template` |

Validation order follows `ppg_game_submit`: caller/gate, game-key format,
order-index range, answer blank/length/control-character checks, availability
and published game lookup, item count and template regex, trimmed answer syntax,
then item lookup and exact-match comparison against `check_answer_key`. The
answer is trimmed before syntax validation and comparison. The RPC has no
throttle because it is read-only. It inserts no `ppg_game_attempts` row and no
`ppg_xp_ledger` row, and it does not change personal best, attempt count, clear
state or daily XP.

## Library and API surface

`lib/games.ts` (pure, client-safe):

- Template, mode, MVP game key, and reward contract constants
- `gameStarsForScore`, `gamePassed`, `gameResultBand`
- `gameScoreForProgress(progress)` HUD score projection matching the server
  formula, with integer half-up rounding and defensive clamping
- `gameWrongPlaceholderAnswer(template, payload)` syntactic wrong answer for
  unsubmitted Challenge items (returns `null` for malformed payloads or
  unsupported templates)
- `gameAnswerSyntaxValid(template, answer)` pure syntax check used by server and
  client tests
- `formatSlideClinicAnswer`, `parseSlideClinicAnswer`,
  `formatChartLabAnswer`, `parseChartLabAnswer`, `formatStageCueAnswer`,
  `parseStageCueAnswer` canonical format and parse helpers
- `isGameKey`
- Payload and result types for start, submit and check responses, plus
  `isGameCheckOkPayload` narrowing guard (`GameCheckOk`, `GameCheckError`,
  `GameCheckResult`, `GameCheckFailureStatus`, `GameCheckRequest`)
- `gameSlideClinicPayload`, `gameChartLabPayload`, `gameStageCuePayload` payload
  guards replacing the old option/card extractors

`lib/sup/gameCatalog.ts` (server only, session client):

- `readPublishedGameForChapter(chapterKey)` and `listPublishedGames()` call the
  `ppg_game_catalog` RPC, which applies published game + published chapter +
  active course + role/gate filtering; rows are re-validated before UI use and
  only `slide_clinic`, `chart_lab`, and `stage_cue` templates are surfaced.
- `GameCatalogRow` carries optional `best`, `attempts` and `cleared` stats from
  `ppg_game_catalog`; when present all three must be valid (`best.score` 0..1000,
  `best.stars` 0..3, non-negative integer `attempts`, boolean `cleared`, and
  `attempts === 0` requires `best {score: 0, stars: 0}`, while `attempts > 0`
  requires `best.stars` to match `gameStarsForScore(best.score)`). Rows with
  partial or malformed stats are dropped and logged like other malformed rows.

`lib/sup/games.ts` (server only, session client):

- `readGameStart(gameKey)` calls `ppg_game_start` and returns `GameStartResult`
- `submitGame({ gameKey, answers, mode, durationMs })` calls `ppg_game_submit`
  and returns `GameSubmitResult`
- `checkGameItem({ gameKey, orderIndex, answer })` calls `ppg_game_check_item`
  and returns `GameCheckResult`; input validation mirrors the route and RPC
  bounds (key format, integer order 1..50, non-blank answer up to 512 characters
  with no control characters), success is validated with
  `isGameCheckOkPayload`, failures map the same stable tokens as submit plus
  `invalid_item` / `game_empty`, and upstream errors are logged and never
  returned raw
- Input shape validation caps `answers` at 50 keys and 512-character non-blank
  values, mirrors the route bounds, and rejects malformed payloads
- Start/submit responses are deeply validated before reaching UI: game key,
  chapter key, template, item order/prompt, template payload shape (slide
  lines/zones/tools; chart preview labels, data, options, and elements; scene
  objects, slots with `object_key` matching a scene object, and cues with a
  valid effect enum), feedback entries, best, and reward fields. The server
  helper mirrors the client cross-field invariants: score 0..1000 with stars
  and passed derived from score, accuracy matching `correct_count / total_items`
  within 4-decimal rounding, feedback length and correct flags matching the
  counts, `best.stars` derived from `best.score`, reward reason and XP
  consistency with the 50 XP daily cap, and start `best`/`attempts`/reward
  consistency. Malformed upstream payloads are logged and become `error`
- All three check for a session, log upstream errors with `logUpstreamError`, and
  return stable status and detail tokens

`app/api/games/submit/route.ts`:

- `POST` only, `force-dynamic`
- Calls `rejectCrossOrigin` first (403 `origin_not_allowed`)
- Requires `Content-Type: application/json` (parameters such as `charset` are
  allowed); other or missing media types return 415
  `{ ok: false, detail: "unsupported_media_type" }` before parsing
- Validates strict JSON body with Zod: `game_key`, `answers` string map capped
  at 50 numeric item keys and 512-character non-blank values without control
  characters, optional `mode`, optional non-negative int4-range `duration_ms`
- Malformed bodies return 400 `{ ok: false, detail: "invalid_input" }`
- Maps result status to HTTP: 400 invalid input, 401 unauthorized, 403 denied,
  404 not found, 409 conflict (reserved), 429 too many requests / rate limited,
  503 not-configured, 500 error
- Responses use `jsonNoStore` with `private, no-store`
- No raw upstream message reaches the client

`app/api/games/check/route.ts`:

- `POST` only, `force-dynamic`
- Calls `rejectCrossOrigin` first (403 `origin_not_allowed`)
- Requires `Content-Type: application/json` (parameters such as `charset` are
  allowed); other or missing media types return 415
  `{ ok: false, detail: "unsupported_media_type" }` before parsing
- Strict Zod body: `game_key` matching the game-key regex, integer
  `order_index` 1..50, `answer` string 1..512 characters, non-blank after trim,
  no C0 control characters or DEL; extra keys are rejected
- Malformed bodies return 400 `{ ok: false, detail: "invalid_input" }`
- Calls `checkGameItem` and returns the validated success payload directly
  (`{ ok: true, correct, correct_answer, explanation_th }`) with 200
- Failure responses are `{ ok: false, detail: <stable token> }` with status 400
  invalid input, 401 unauthorized, 403 denied, 404 not found, 503 not-configured,
  500 error
- Responses use `jsonNoStore` with `private, no-store`; raw upstream messages are
  logged server-side only

Game submit rate limiting is enforced in the RPC per learner (30 accepted
attempts per rolling 60 seconds) and mapped to 429; GAME-07 covers remaining
adversarial pace and abuse checks. The check route is read-only and has no
attempt/XP writes, so the submit throttle remains the only rate gate. The
learner-scoped transaction advisory lock prevents duplicate reward races and
daily-cap races across games.

## Accessibility and anti-cheat rules

UI implementation belongs to GAME-03 and GAME-04 follow-up work. These rules are
part of the contract:

- All controls work by keyboard and touch. Slide Clinic and Stage Cue provide
  tap or select controls in addition to drag and drop. Chart Lab toggles are
  buttons or checkboxes.
- Chart Lab previews update live when the chart type or elements change. Stage
  Cue has a Play button that replays the placed cue sequence with the cue's CSS
  effect; preview is client-side only and carries no correctness signal.
- Feedback uses `aria-live` announcements and keeps focus in a predictable place
  after each answer and after submit.
- Motion respects `prefers-reduced-motion`. Feedback never relies on color alone.
- Thai-only copy, with answer text and explanation text shown after submit (and
  for the checked item after an immediate check).
- The result screen states that the game is practice and does not count toward
  exams or research.
- Answer keys and explanations are never sent in the start payload. Direct table
  reads of `ppg_game_items` are denied. The immediate check response reveals
  only the answer and explanation for the item the learner just submitted; it
  writes no attempt or XP.
- Client scores are ignored. The server recomputes correctness, score, stars,
  streak, and reward.
- Malformed or tampered answers return stable 400 errors instead of exceptions,
  both on check and on submit.
- Low scores are not shown publicly. Personal best is visible only to the learner
  through the start, submit and catalog payloads.
- Replays improve the personal best only. XP is idempotent per game and capped per
  day.

## Entry points for the UI follow-up

The backend exposes the data needed for both entry points; no pages, layouts, or
message files changed in this slice.

- Chapter overview: show a game card for chapters 4, 6, and 8 when a playable game
  exists for the chapter (published game, published chapter, active course). The
  card links to the chapter game route, which calls `readGameStart`.
- Learner dashboard: catalog listing of playable games (title, description,
  link) from `listPublishedGames()`. Catalog rows now also carry the caller's
  per-game cabinet stats (`best`, `attempts`, `cleared`) for cabinet-style cards.
  Daily XP is still read from the start payload on the game page.
- Game HUD: per-mission immediate check via `checkGameItem` / `POST
  /api/games/check`, live score projection via `gameScoreForProgress`, and
  Challenge timeout/heartbreak auto-finish answers via
  `gameWrongPlaceholderAnswer`.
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

- D7: owner or advisor review of the seeded Thai game copy, mock slides, chart
  data stories, stage scenes, and explanations is pending. Migrations seed the
  games as draft and `supabase/seed.sql` publishes them only locally; production
  publication requires a separate owner-approved migration or admin step after
  D7/D8/D9 sign-off.
- D8: XP reward policy is provisional, including the +10 XP first-clear reward,
  50 XP daily Asia/Bangkok cap, no XP on replay, and no public board.
- D8 (open risk): post-submit review reveals correct answers and explanations,
  so a learner can submit, read the feedback, replay, and clear for the
  first-clear XP. The Game Feel immediate check makes this easier: a learner can
  call `/api/games/check` for each item before submitting and then submit a
  perfect first attempt for the +10 XP clear. The check RPC is read-only and the
  reward behavior is unchanged; this practice-only answer-reveal risk remains
  pending an owner D8 decision on withholding answers until after submit, or
  limiting first-clear XP to a first-attempt pass. The check endpoint itself
  does not grant XP or write attempts.
- D7 (updated content): the chart preview labels and Stage Cue `object_key`
  fields are new seed content and remain part of the pending owner/advisor D7
  review.
- D9: the MVP three-game scope is provisional, including the interactive
  templates and chapter choices. The owner may swap one game for Ribbon Rush or
  Slide Storyline before implementation ships to learners.
- No production deploy or production migration apply is part of this task. A
  backed-up production apply remains required before rollout.
- Research exports are unchanged and do not read the XP ledger or game attempts.
- Local seam tests assert the local seed baseline for learner 64110001 (0 XP
  total, 0 game_clear XP). The production invariant of 2300 XP for that learner
  is documented separately and must not be asserted locally unless the local
  database is seeded to match production.
