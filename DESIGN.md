# Design System: PPGA Quest Console

The source of truth for learner, teacher and admin surfaces. This is a V5
redesign of the gamified presentation-program course. Values live in
`app/globals.css`; this file explains the system, the layout contracts and the
choices that are deliberate.

## 1. Visual Theme and Atmosphere

A vocational course presented as a game console. The persistent dark rail is
the console, and every page is a quest board on warm paper. Ink outlines, hard
offset shadows and checker strips carry the arcade identity. The mood is
focused rather than childish: teachers get a working console, admins get a
command centre, learners get a path with one clear next step.

- Density: balanced. Comfortable spacing, not a cockpit.
- Variance: grouped columns and a fixed rail. One accent per section.
- Motion: short presses and state transitions. No autoplay loops.
- Signature: the persistent role rail with the scoreboard XP card and the
  nine-node learner quest path.

## 2. Colour Palette and Roles

Every colour is a token in `app/globals.css`. Components never carry a literal
colour. Each colour has one job.

| Descriptive name | Token | Hex | Role |
| --- | --- | --- | --- |
| Coral signal | `--ppg-pink-300` | `#ff4d6d` | Primary action, current quest node |
| Deep coral | `--ppg-pink-500` | `#d92e55` | Primary border and pressed edge |
| Coral ink | `--ppg-pink-ink` | `#a30f33` | Pink used as text |
| Teal signal | `--ppg-blue-300` | `#00b8d9` | Secondary accent, focus-adjacent detail |
| Paper blue | `--ppg-bg-body` | `#eef1f6` | Page canvas |
| Warm paper | `--ppg-bg-surface` | `#fffdf8` | Every panel and card |
| Ink | `--ppg-ink` | `#141225` | Text, outlines, rail background |
| Muted ink | `--ppg-muted` | `#55516b` | Secondary text |
| Reward gold | `--ppg-gold` | `#ffc53d` | XP, active nav, score tiles |
| Growth mint | `--ppg-mint` | `#8fe388` | Completed quest nodes |
| Support violet | `--ppg-purple` | `#8a7df0` | Small support accents only |
| Success | `--ppg-status-success` | `#177a4f` | Success text and icon |
| Warning | `--ppg-status-warning` | `#a55b00` | Warning text |
| Error | `--ppg-status-error` | `#c62828` | Error and destructive text |
| Locked | `--ppg-status-locked` | `#8a93a8` | Locked borders and icons |

Rail surfaces and text have their own tokens
(`--ppg-rail-text`, `--ppg-rail-muted`, `--ppg-rail-panel`, `--ppg-rail-line`,
`--ppg-rail-border`, `--ppg-rail-hover`). Shadows are three hard ink offsets
(`--ppg-shadow-pixel-1/2/3`) plus named soft shadows for overlays.

Rules:

1. Coral fills use ink text. White on coral is 3.2:1 and never ships.
2. Small text uses ink, coral ink or muted ink. Pastel fills never carry
   small text without an ink pair.
3. State always has a word or an icon beside the colour.
4. Gold belongs to XP, the active rail item and rewards. It is not a general
   card colour.
5. One primary action per view. Secondary actions use the cream outline face.

## 3. Typography Rules

Two families, both loaded through `next/font`:

- **Display**: Press Start 2P. The wordmark, numerals, short Latin headings
  and game labels. It has no Thai glyphs; Thai text falls back to the body
  family, so never set Thai prose in the display role.
- **Body**: Noto Sans Thai and Latin. Every Thai sentence, label, button,
  table cell and lesson paragraph.

Scale: page h1 26-32px, section h2 18-22px, body 16px, secondary 13-14px,
labels 11.5-12.5px. Body line-height 1.5-1.8. Thai prose in the reader is
18px at 1.8. Numerals in stats, XP and counters use tabular figures.

Rules:

- Never uppercase or letter-space a label. Group names and nav labels are
  sentence case.
- Cap long-form prose at 60-75 characters per line.
- Use `text-wrap: pretty` for paragraphs and `balance` for short headings.
- A truncated value always has a route to the full value.

## 4. Component Stylings

### App frame

- **Role rail**: 264px, fixed, ink background, coral right edge. Brand at the
  top, grouped navigation in the middle, XP scoreboard at the bottom for
  learners. Active item is gold with ink text and a coral offset.
- **Top bar**: warm paper, sticky, 2px ink bottom edge. Holds the page
  context, language and logout on desktop; logo, compact XP and the drawer
  toggle on phones.
- **Mobile drawer**: below the top bar, ink panel, grouped links, language and
  logout at the bottom. The menu toggle remains visible so the drawer can
  close.
- **Skip link**: first tab stop, gold plate with an ink border.

### Surfaces

- **Cards and panels**: warm paper, 2px ink border, 12px radius, 4px ink
  offset. Hover moves one pixel and grows the offset. No blurred lift.
- **Hero**: paper panel with a teal wash and a checker base. One title, one
  sentence, one primary action.
- **Stat tile**: cream tile inside a panel, display numeral, body label.
- **Action card**: 46px gold icon tile, title, description, trailing play
  mark. The whole card is one link.

### Learner path

- **Quest path**: nine nodes in a grid on desktop and a horizontal snap track
  on phones. Gold numeral coin, title and state label. Current node is coral;
  completed nodes are mint; locked nodes are dashed grey and not links.
- **XP bar and progress bar**: segmented ink-edged tracks with a coral fill.
- **Level and XP chips**: gold score chip and coral level chip on the rail
  and top bar.

### Forms

- **Inputs**: paper surface, 2px ink border, 8px radius, 16px text. Visible
  label above, hint below. Focus ring is 3px ink.
- **Primary button**: solid coral, 2px ink border, 8px radius, 4px ink offset.
  Hover moves up 1px, press moves down 2px and shrinks the offset.
- **Secondary button**: cream, ink border, 3px offset.
- **Danger**: paper face with error-red text and offset.

### Data surfaces

- **Tables**: ink header row with paper text, paper rows, 1px rules. Wide
  tables own their horizontal scroll and the scroll region is keyboard
  reachable.
- **Leaderboard**: gold, silver and bronze podium panels with ink borders;
  flat high-score rows below.
- **Badges**: gold medallion for earned, dashed grey card and grayscale icon
  for locked.

### Overlays

- **Learner dialog**: native `<dialog>`, capped at 1040px and 85dvh, ink
  border, paper surface. Focus is trapped and returned.
- **Reward celebration**: paper card with a green edge, gold medallion and a
  reduced-motion stop.

## 5. Layout Principles

- Desktop: fixed 264px rail, content column capped at 1160px with 28px side
  padding. The page scrolls under the sticky top bar.
- Breakpoint: 1024px. Below it the rail becomes the drawer and the top bar
  becomes one compact row. The learner quest path becomes a horizontal snap
  track.
- Spacing scale: 4 / 8 / 16 / 24 / 32px. Groups are separated by at least
  twice the gap inside them.
- Every block shares the content edges. Controls sit inside the margins.
- 44px minimum touch targets, 8px minimum gaps between adjacent targets.
- `overflow-x: clip` on `html` and `body`. No page scrolls sideways at 320px.

## 6. Motion

- 100-200ms for presses and state changes; transform and opacity only.
- Buttons move 1-2px and change their hard offset. Nothing scales.
- No autoplay loops. The title-screen decorations rest.
- Every animation has a `prefers-reduced-motion: reduce` fallback.
- Focus rings appear instantly and are never transitioned.

## 7. Accessibility Floor

- WCAG 2.2 AA contrast for every text pair, including button labels.
- Visible `:focus-visible` on every interactive surface. Ink on light
  surfaces, gold on the dark rail.
- Native elements first: radios, buttons, `<dialog>`, `<details>`, selects.
- Every control has an accessible name; icons are `aria-hidden`.
- Keyboard reaches every path, including table scroll regions.
- The page remains readable with scripting off; server-rendered content is
  never hidden behind an animation.

## 8. Anti-patterns

- Emoji as a UI icon or in headings.
- White text on coral, gold or teal.
- Soft blurred shadows on content. The hard offset is the depth.
- Purple-to-blue gradients.
- Uppercase or tracked labels.
- Autoplaying decorative loops.
- More than one primary action in a view.
- A second navigation pattern on the same screen without a reason.
- Cards inside cards without a real grouping purpose.

## 9. How the system was built

The V5 pass used five design skill families. Their output was applied where
it served the owner's game theme and the app's jobs, and rejected where it
would replace the brand.

- **UI UX Pro Max**: ran `--design-system` for a gamified education console
  and targeted UX searches for navigation hierarchy, progress and empty
  states, inline validation and touch spacing. Adopted: grouped nav, active
  state, progress for multi-step flows, inline field errors, 44px targets,
  empty-state guidance. Rejected: its Claymorphism style, indigo/orange
  palette and Baloo 2 / Comic Neue type pairing, which would replace the
  owner's pastel-arcade identity. The pixel-art style and Press Start 2P
  pairing confirmed the display face.
- **Interface Skills**: applied `better-layout` (space grouping, shared
  edges, one primary action, growth-safe containers), `better-typography`
  (scale, line-height, measure, tabular numerals), `better-colors` (role
  tokens, one action fill, measured pairs), `better-motion` (press-only
  motion, reduced-motion fallbacks), `better-accessibility` (names, focus,
  targets) and `better-ui` (offset shadows, icon stroke).
- **Taste Skill**: applied the nine house rules: real content on every
  screen, equal edges, one system, no captions, hover and press feedback, no
  autoplay, and the finish gate. Its consistency run on the login screen
  caught the coral gradient falling to 4.4:1 and the focus ring contrast;
  both were fixed (solid coral fill, ink ring).
- **Hallmark**: the Floor is enforced. The CSS opens with the Hallmark stamp;
  every colour is a token; `html` and `body` use `overflow-x: clip`; there is
  no `transition: all`, no purple-to-blue gradient, no emoji icon and no
  motion without a reduced-motion fallback. `sloplint --scope app` reports
  0 FAIL, 0 REFLEX and 0 WARN.
- **Stitch Skills**: this `DESIGN.md` follows the Stitch semantic structure
  (atmosphere, palette roles, typography, component behaviours, layout,
  motion, anti-patterns). The full Stitch screen-generation flow needs the
  Stitch MCP server, which is not connected in this environment.

App-screen checks (section rhythm, marketing hero copy, a visible label for a
compact language select) are waived with reason: they describe marketing
pages, not authenticated consoles. The one intentional source detail is the
card-level focus ring on course and lesson links; the link itself drops its
outline because the whole card paints the ring.
