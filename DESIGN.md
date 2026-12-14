# PPGA design system

The source of truth for the learner and staff surfaces. It records the
owner-authored game direction and the V4 "Arcade Quest" redesign of
December 2026. Values live in `app/globals.css`; this file explains what
they mean and which choices are deliberate.

## Atmosphere

A presentation-program course presented as a game you can walk through.
The shell is a dark arcade cabinet. The pages are a quest board: a pale
blue grid, cream paper panels, ink outlines, hard offset shadows and
checker strips. Pink is the primary, cyan the secondary, gold the reward,
mint the success colour and purple a support accent.

- Density: balanced. Comfortable spacing, never a cockpit.
- Variance: symmetric grids; one accent panel per section.
- Motion: short and mechanical. Presses move, content does not bounce.

## Colour

Every colour is a `var(--ppg-*)` token in `app/globals.css`. Components
never carry a literal colour.

| Token | Value | Role |
| --- | --- | --- |
| `--ppg-pink-300` | `#ff5c8a` | Primary fill and borders |
| `--ppg-pink-500` | `#e33b6f` | Primary deep edge |
| `--ppg-pink-ink` | `#ab0f45` | Pink as text |
| `--ppg-blue-200` | `#e7f3ff` | Page background |
| `--ppg-blue-300` | `#35c6ff` | Cyan secondary, focus ring, cabinet edge |
| `--ppg-ink` | `#1a1433` | Ink, cabinet, outlines |
| `--ppg-bg-surface` | `#fffdf5` | Cream card surface |
| `--ppg-muted` | `#5a5470` | Secondary text |
| `--ppg-line` | `#d9d2c2` | Quiet dividers |
| `--ppg-gold` | `#ffc93c` | Reward surface, active tab, XP |
| `--ppg-status-success` | `#1f7a4f` | Success text and icon |
| `--ppg-status-error` | `#b91c1c` | Error and destructive text |
| `--ppg-status-locked` | `#8a93a8` | Locked borders and icons |

Rules:

1. Bright fills carry ink text. White on pink never ships.
2. Small text uses ink, `--ppg-pink-ink`, or `--ppg-muted`.
3. Colour never carries state alone. A word, an icon, or both sit beside it.
4. Gold is the reward colour and the active-tab colour. Do not spend it on
   ordinary cards.
5. The page grid and checker strips are background furniture. They never sit
   behind body text without a card surface in between.

## Typography

Two families, both loaded through `next/font`:

- **Display** (`--font-ppg-display`, Press Start 2P): the wordmark, short
  Latin labels, numerals and page titles. It has no Thai glyphs, so Thai
  headings fall back to the body family. Do not set Thai sentences or body
  copy in the display role.
- **Body** (`--font-ppg-body`, Noto Sans Thai and Latin): every Thai
  sentence, UI label, button, lesson title and paragraph.

Scale: page h1 24 to 32px, section h2 18 to 22px, body 16px, secondary 13 to
14px, labels 12 to 13px. Body line-height 1.5 to 1.8. Thai prose in the
reader is 18px at 1.8.

## Space, radius, shadow

- Spacing scale: 4 / 8 / 16 / 24 / 32px (`--ppg-space-1…5`).
- Radii: 6 / 10 / 14px; pills 999px.
- Borders: 2px ink on cards and inputs, 3px on the hero and the login card.
  Thin neutral lines are for dividers only.
- Shadows: hard offsets in ink at 2, 4 and 6px. No soft blurred lift on
  content. The offset shadow is the depth, so hover moves by one pixel and
  the offset grows, never a blur.

## Components

- **Shell**: ink cabinet with a checker strip under it, pixel wordmark,
  gold active tab, and a dark scoreboard plate around the XP chips.
- **Login**: a dark starfield title screen. The cream card carries a checker
  strip on its top edge, a gold medallion for the mascot and a hard pink
  offset under the card.
- **Primary action**: pink fill, 2px ink border, 8px radius, 4px ink offset.
  One per context. Pressing it moves down and the offset shrinks.
- **Secondary action**: cream fill with an ink border and a 3px ink offset.
- **Cards**: cream surface, 2px ink border, 10px radius, 4px ink offset.
  State-bearing cards keep their token border: open pink, cleared green,
  locked dashed grey.
- **Level tiles**: the course catalogue is a grid of level cards. The numeral
  sits in a gold tile with an ink border; the state chip carries a check,
  play or lock icon plus its copy. The current level is the pink card.
- **Lesson reader**: the header is a quest banner with its own checker base.
  The step index is a quest log; the current step is the gold row.
- **Instruments**: each quiz is a console panel. The answered counter is a
  dark sticky scoreboard; the selected option turns gold with an ink border.
- **Badges**: a trophy cabinet. Earned badges get a gold medallion; locked
  badges are dashed grey with a grayscale icon.
- **Leaderboard**: three podium cards in gold, silver and bronze with ink
  borders, plus a flat high-score list.
- **Icons**: the stroke set in `components/Icon.tsx`, 24px grid, 2px stroke,
  currentColor, always `aria-hidden` beside a visible label. No emoji.

## Motion

- 100 to 200ms for presses and state changes.
- Buttons translate by 1 to 2px and change their shadow offset. Nothing
  scales.
- Animate transform and opacity only.
- Every animation has a `prefers-reduced-motion: reduce` fallback.
- No autoplay. The login mascot and the hero glow are the only decorative
  loops and they stop under reduced motion.

## Accessibility floor

- WCAG 2.2 AA contrast for every text pair; 44px touch targets.
- Visible `:focus-visible` ring on every interactive surface.
- The page never scrolls sideways.
- Forms have visible labels; hints sit under the field at 12.5px muted.
- Native elements first: radios, buttons, `<dialog>`, `<details>`.
- Checker strips and grid lines are decoration. Every state also has text.

## Anti-patterns

- Emoji as a UI icon, or emoji in headings and status copy.
- White text on pink, gold or cyan.
- Soft blurred shadows on content. The offset is the game.
- Checker or grid lines directly behind long body copy.
- Multiple competing accent colours on one card.
- The display font on Thai sentences.
- A second primary button competing with the page's one action.
- Pills for everything. Square-ish corners are part of the arcade face.
