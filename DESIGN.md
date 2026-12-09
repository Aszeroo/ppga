# PPGA design system

The source of truth for the learner and staff surfaces. It records the
owner-authored V3 pastel-arcade direction (ADR-0004) and the craft rules
added in the 2026-12 design pass. Values live in `app/globals.css`; this file
explains what they mean and which choices are deliberate.

## Atmosphere

A cheerful vocational-classroom arcade: light blue paper, white cards,
pink as the primary, blue and purple as support, mint and gold for success
and reward. Playful, never childish; decorative elements stay behind the
content.

- Density: balanced (4/10). Comfortable spacing, not a cockpit.
- Variance: mostly symmetric grid; one accent card per section at most.
- Motion: restrained. Hover lifts, short state transitions, no autoplay.

## Colour

Every colour is a `var(--ppg-*)` token in `app/globals.css`. Components never
carry a literal colour.

| Token | Value | Role |
| --- | --- | --- |
| `--ppg-pink-300` | `#ff6da0` | Primary fill, borders, decorative strips |
| `--ppg-pink-500` | `#e65090` | Primary border / deep fill |
| `--ppg-pink-ink` | `#c2255c` | Pink as TEXT (5.0:1 on the page blue) |
| `--ppg-blue-200` | `#eaf2ff` | Page background |
| `--ppg-blue-300` | `#6db4ff` | Secondary border, focus ring |
| `--ppg-blue-500` | `#1a202c` | Ink |
| `--ppg-ink` | `#1a202c` | Body headings, button text |
| `--ppg-muted` | `#4a5568` | Secondary text |
| `--ppg-line` | `#dfe2e7` | Neutral card border |
| `--ppg-status-success` | `#276749` | Success text/icon (6.7:1 on white) |
| `--ppg-status-error` | `#c53030` | Destructive/error text (5.5:1 on white) |
| `--ppg-gold` | `#ffd700` | Reward surface (XP chip) |

Rules:

1. Pastel fills carry ink text. White on `#ff6da0` is 2.6:1 and never ships.
2. Small text uses `--ppg-pink-ink`, `--ppg-muted`, or ink, never the pastel
   pink or pastel blue.
3. Colour never carries state alone: a state always has a word, an icon, or
   both beside it.
4. Gold and other bright fills use ink text (the XP chip is the reference).

## Typography

Two families, both loaded through `next/font`:

- **Display** (`--font-ppg-display`, Press Start 2P): the wordmark and
  short Latin headings only. It has no Thai glyphs. Do not use it for Thai
  sentences or for Thai titles in narrow cards; the metric-matched fallback
  breaks Thai words mid-syllable.
- **Body** (`--font-ppg-body`, Noto Sans Thai and Latin): every Thai
  sentence, every UI label, body copy, buttons, lesson titles in cards.

Scale: page h1 26–32px, section h2 18–22px, body 16px, secondary 13–14px,
labels 12–13px. Body line-height 1.5–1.8. Thai prose in the reader is 18px
at 1.8.

## Space, radius, shadow

- Spacing scale: 4 / 8 / 16 / 24 / 32px (`--ppg-space-1…5`).
- Radii: 8 / 16 / 24px, pills 999px.
- Borders: 1px line for quiet surfaces, 2px for cards, 3px for emphasis.
  Four to six pixel borders are reserved for the title-screen frame, not
  for every card.
- Shadows: three soft lift levels; no stepped pixel offsets on content.

## Components

- **Primary action**: pink gradient with ink text, 14px radius, one per
  context. Secondary action: blue-tinted outline chip, never a second pink
  button.
- **Cards**: white surface, 2px neutral line, 24px radius. State lives in a
  chip and, for course cards, in the border colour (open pink, cleared
  green, locked grey dashed).
- **Locked surfaces**: flat grey, muted but readable text, dashed border,
  lock glyph. No hazard stripes over text.
- **Course catalogue**: a card grid at every width. The road connectors and
  floating numerals belong to the single-column challenge track, not the
  catalogue.
- **Slide gallery**: big slide first, then one horizontal filmstrip. No
  two-column sidebar.
- **Icons**: the stroke set in `components/Icon.tsx`, 24px grid, 2px stroke,
  currentColor, always `aria-hidden` beside a visible label. No emoji as a
  UI icon.

## Motion

- 140–300ms for state changes; hover lift 2px at most.
- Animate transform and opacity; never width/height/top/left for layout.
- Every animation has a `prefers-reduced-motion: reduce` fallback.
- No autoplay, no infinite bounce on content (the login mascot is the one
  decorative exception and stops under reduced motion).

## Accessibility floor

- WCAG 2.2 AA contrast for every text pair; 44px touch targets.
- Visible `:focus-visible` ring on every interactive surface.
- The page never scrolls sideways; overflow-x is clipped on `html`/`body`.
- Forms have visible labels; hints sit under the field at 12.5px muted.
- Native elements first: radios, buttons, `<dialog>`, `<details>`.

## Anti-patterns

- Emoji as a UI icon, or emoji in headings and status copy.
- White text on pastel pink, gold, or mint.
- Full-surface diagonal stripes behind text.
- Multiple competing accent colours on one card (pink + blue + yellow +
  green borders in the same row).
- The display font on Thai sentences.
- A second primary button competing with the page's one action.
