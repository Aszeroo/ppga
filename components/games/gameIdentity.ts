import type { GameTemplate } from '../../lib/games'

/**
 * Learning Arcade per-game identity helpers (pure; safe for server and client).
 *
 * The original three games mapped one boss/theme per template. The nine-chapter
 * roster adds six games that share templates (story_order chapters 1/2, hotspot
 * chapters 3/7/9, slide_clinic chapter 5), so identity resolves by chapter /
 * game_key first (falling back to the template and, for hotspot, the surface).
 * Pure module: server components (ArcadeCabinet) and client components
 * (GamePlayer, BattleStage, GameEnemy) share the same mapping.
 */

export type EnemyMood = 'idle' | 'attack' | 'hit' | 'defeated'

export type EnemySlug =
  | 'bug'
  | 'glitch'
  | 'phantom'
  | 'plot'
  | 'cursor'
  | 'clutter'
  | 'diagram'
  | 'fright'

export interface GameEnemyMeta {
  slug: EnemySlug
  nameKey: string
  tauntKey: string
}

export const GAME_ENEMY_BY_SLUG: Record<EnemySlug, GameEnemyMeta> = {
  bug: { slug: 'bug', nameKey: 'enemyBugName', tauntKey: 'enemyBugTaunt' },
  glitch: { slug: 'glitch', nameKey: 'enemyChartName', tauntKey: 'enemyChartTaunt' },
  phantom: { slug: 'phantom', nameKey: 'enemyStageName', tauntKey: 'enemyStageTaunt' },
  plot: { slug: 'plot', nameKey: 'enemyPlotName', tauntKey: 'enemyPlotTaunt' },
  cursor: { slug: 'cursor', nameKey: 'enemyCursorName', tauntKey: 'enemyCursorTaunt' },
  clutter: { slug: 'clutter', nameKey: 'enemyClutterName', tauntKey: 'enemyClutterTaunt' },
  diagram: { slug: 'diagram', nameKey: 'enemyDiagramName', tauntKey: 'enemyDiagramTaunt' },
  fright: { slug: 'fright', nameKey: 'enemyFrightName', tauntKey: 'enemyFrightTaunt' },
}

export type GameEnemyTemplateKey = 'slide_clinic' | 'chart_lab' | 'stage_cue'

export const GAME_ENEMY_BY_TEMPLATE: Record<GameEnemyTemplateKey, GameEnemyMeta> = {
  slide_clinic: GAME_ENEMY_BY_SLUG.bug,
  chart_lab: GAME_ENEMY_BY_SLUG.glitch,
  stage_cue: GAME_ENEMY_BY_SLUG.phantom,
}

export interface GameIdentityContext {
  template?: GameTemplate | string
  gameKey?: string
  chapterKey?: string
  surface?: string
}

const CHAPTER_ENEMY_SLUG: Record<string, EnemySlug> = {
  '01': 'plot',
  '02': 'plot',
  '03': 'cursor',
  '04': 'bug',
  '05': 'clutter',
  '06': 'glitch',
  '07': 'diagram',
  '08': 'phantom',
  '09': 'fright',
}

function readChapterNumber(gameKey?: string, chapterKey?: string): string {
  const source = `${chapterKey ?? ''} ${gameKey ?? ''}`
  const match = /chapter-(\d{2})/.exec(source)
  return match ? match[1] : ''
}

/** Resolve the boss for a game by chapter/game_key first, then template and
 * (for hotspot) surface. Unknown/scenario_branch falls back to the bug boss. */
export function gameEnemyForGame(context: GameIdentityContext): GameEnemyMeta {
  const chapter = readChapterNumber(context.gameKey, context.chapterKey)
  if (chapter && CHAPTER_ENEMY_SLUG[chapter]) {
    return GAME_ENEMY_BY_SLUG[CHAPTER_ENEMY_SLUG[chapter]]
  }
  if (context.template === 'chart_lab') return GAME_ENEMY_BY_SLUG.glitch
  if (context.template === 'stage_cue') return GAME_ENEMY_BY_SLUG.phantom
  if (context.template === 'slide_clinic') return GAME_ENEMY_BY_SLUG.bug
  if (context.template === 'story_order') return GAME_ENEMY_BY_SLUG.plot
  if (context.template === 'hotspot') {
    if (context.surface === 'ribbon') return GAME_ENEMY_BY_SLUG.cursor
    if (context.surface === 'smartart' || context.surface === 'table') {
      return GAME_ENEMY_BY_SLUG.diagram
    }
    if (context.surface === 'delivery') return GAME_ENEMY_BY_SLUG.fright
    return GAME_ENEMY_BY_SLUG.cursor
  }
  return GAME_ENEMY_BY_SLUG.bug
}

/** Compatibility helper for the template-only call sites/tests. */
export function gameEnemyForTemplate(
  template: GameTemplate | string,
  context: Omit<GameIdentityContext, 'template'> = {},
): GameEnemyMeta {
  return gameEnemyForGame({ ...context, template })
}

export type GameTheme =
  | 'slide_clinic'
  | 'chart_lab'
  | 'stage_cue'
  | 'storybook'
  | 'command_deck'
  | 'puzzle_lab'
  | 'event_stage'

export const GAME_THEME_LABEL_KEYS: Record<GameTheme, string> = {
  slide_clinic: 'themeSlideClinic',
  chart_lab: 'themeChartLab',
  stage_cue: 'themeStageCue',
  storybook: 'themeStorybook',
  command_deck: 'themeCommandDeck',
  puzzle_lab: 'themePuzzleLab',
  event_stage: 'themeEventStage',
}

/**
 * Resolve the visual theme: the original three templates keep their values
 * (existing CSS/test contracts), story_order gets the storybook theme and
 * hotspot maps by chapter/surface to command_deck, puzzle_lab or event_stage.
 */
export function gameThemeFor(context: GameIdentityContext): GameTheme {
  if (context.template === 'slide_clinic') return 'slide_clinic'
  if (context.template === 'chart_lab') return 'chart_lab'
  if (context.template === 'stage_cue') return 'stage_cue'
  if (context.template === 'story_order') return 'storybook'
  if (context.template === 'hotspot') {
    const chapter = readChapterNumber(context.gameKey, context.chapterKey)
    if (chapter === '03') return 'command_deck'
    if (chapter === '07') return 'puzzle_lab'
    if (chapter === '09') return 'event_stage'
    if (context.surface === 'ribbon') return 'command_deck'
    if (context.surface === 'smartart' || context.surface === 'table') return 'puzzle_lab'
    if (context.surface === 'delivery') return 'event_stage'
    return 'command_deck'
  }
  return 'slide_clinic'
}
