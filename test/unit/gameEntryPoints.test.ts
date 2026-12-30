import { test, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import thMessages from '../../messages/th.json'
import { findAdHocColors } from '../helpers/adHocColor'

/**
 * GAME-03/GAME-04 static guards: the arcade route, both learner entry points,
 * the client message namespace, the Thai copy contract and the token-only
 * components/CSS. Pure source inspection, no database required.
 */
const base = process.cwd()
const read = (file: string) => readFileSync(`${base}/${file}`, 'utf8')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry)
    return statSync(full).isDirectory() ? walk(full) : [full.replace(/\\/g, '/')]
  })
}

function hasThai(value: string): boolean {
  return [...value].some((ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code >= 0x0e00 && code <= 0x0e7f
  })
}

test('routing registers the chapter game pathname', () => {
  const routing = read('lib/i18n/routing.ts')
  expect(routing).toContain("'/course/[moduleKey]/game': '/course/[moduleKey]/game'")
})

test('the game route page validates the chapter, reads catalog + start, renders GamePlayer keyed by game and maps every state to Thai copy', () => {
  const page = read('app/[locale]/course/[moduleKey]/game/page.tsx')
  expect(page).toContain("export const dynamic = 'force-dynamic'")
  expect(page).toContain('isChapterKey(moduleKey)')
  expect(page).toContain('notFound()')
  expect(page).toContain('readPublishedGameForChapter(moduleKey)')
  // Empty catalog for a closed-gate learner renders the gate surface instead
  // of notFound(); the gate is read from the learner's own rows (never the
  // catalog oracle), and open-gate learners/staff keep the 404 path.
  expect(page).toContain('readGateViaTable()')
  expect(page).toContain('readOwnProfile()')
  expect(page).toContain('isArcadeGateClosedForLearner(gate, role)')
  expect(page).toContain("bodyKey=\"unavailableGateBody\"")
  expect(page).toContain("bodyKey === 'unavailableGateBody'")
  expect(page).toContain('readGameStart(catalog.game.game_key)')
  expect(page).toContain('key={start.game.game_key}')
  expect(page).toContain('<GamePlayer key={start.game.game_key} start={start} chapterKey={moduleKey} />')
  expect(page).toContain("t('pages.game.title')")
  expect(page).toContain("t('pages.game.description')")
  expect(page).toContain('unavailableGateBody')
  expect(page).toContain('unavailableUnauthorizedBody')
  expect(page).toContain('unavailableNotFoundBody')
  expect(page).toContain('unavailableNotConfiguredBody')
  expect(page).toContain('unavailableBack')
  expect(page).toContain("pathname: '/course/[moduleKey]'")
  expect(page).toContain('data-ppg-game-page={start.game.game_key}')
  // Unauthorized surface also offers a direct sign-in link plus both back links.
  expect(page).toContain("bodyKey === 'unavailableUnauthorizedBody'")
  expect(page).toContain('data-ppg-game-signin="true"')
  expect(page).toContain('href="/login"')
  expect(page).toContain("t('unavailableSignIn')")
  expect(page).toContain('data-ppg-game-unavailable-back="true"')
  expect(page).toContain('data-ppg-game-map-back="true"')
  // Raw backend detail is only compared for state mapping, never rendered.
  expect(page).not.toMatch(/\{\s*(?:start|catalog)\.detail\s*\}/)
  expect(page).not.toContain('detail={')
  expect(page).toContain("start.detail === 'gate_closed'")
})

test('chapter overview renders the published game card only for a learner on an accessible chapter', () => {
  const page = read('app/[locale]/course/[moduleKey]/page.tsx')
  expect(page).toContain('readPublishedGameForChapter(chapterKey)')
  expect(page).toContain('data-ppg-game-card={gameState.game.game_key}')
  expect(page).toContain('data-ppg-game-link="true"')
  expect(page).toContain("pathname: '/course/[moduleKey]/game'")
  expect(page).toContain("tG('entryTitle')")
  expect(page).toContain("tG('entryCta')")
  expect(page).toContain("tG('entryPracticeNote')")
  // Locked chapters (state.status !== 'ok') and staff/teacher roles never
  // read the catalog or render the card.
  expect(page).toContain('readOwnProfile()')
  expect(page).toContain('canShowChapterGame({ chapterStatus: state.status, role })')
  expect(page).toContain('showGame')
  expect(page).toContain("Promise.resolve({ status: 'empty' as const, detail: 'not-visible' })")
  expect(page).toContain("{showGame && gameState.status === 'ok' && gameState.game")
  expect(page).toContain('<ChapterOverview chapterKey={moduleKey} state={state} role={role} />')
  // The card only renders for a present published game; the existing mission/test
  // sections stay intact.
  expect(page).toContain('data-ppg-chapter-mission')
  expect(page).toContain('data-ppg-lesson-card')
})

test('learner dashboard lists published games only when the gate is open for a learner', () => {
  const page = read('app/[locale]/page.tsx')
  expect(page).toContain('listPublishedGames()')
  expect(page).toContain("import { canShowArcadeHub } from '../../lib/arcadeAccess'")
  expect(page).toContain('async function LearnerHub({ role }: { role: string | null | undefined })')
  expect(page).toContain('const arcadeEligible = canShowArcadeHub(gate, role)')
  expect(page).toContain('const games = arcadeEligible ? await listPublishedGames() : null')
  expect(page).toContain('<ArcadeHubSection')
  expect(page).toContain('gate={gate}')
  expect(page).toContain('role={role}')
  expect(page).toContain("tG('arcadeTitle')")
  expect(page).toContain("tG('arcadeIntro')")
  expect(page).toContain("tG('enterArcade')")
  expect(page).toContain("tG('arcadePracticeNote')")
  expect(page).toContain("tG('machineLabel')")
  expect(page).toContain("tG('starsEarned')")
  // The games section lives inside LearnerHub, before the StaffHome component.
  const learnerStart = page.indexOf('async function LearnerHub(')
  const staffStart = page.indexOf('async function StaffHome(')
  const arcadeAt = page.indexOf('<ArcadeHubSection')
  expect(learnerStart).toBeGreaterThan(-1)
  expect(staffStart).toBeGreaterThan(learnerStart)
  expect(arcadeAt).toBeGreaterThan(learnerStart)
  expect(arcadeAt).toBeLessThan(staffStart)
  // The single primary CTA marker is untouched.
  expect(page.match(/data-ppg-cta="primary"/g)?.length).toBe(1)

  const arcade = read('components/games/ArcadeHubSection.tsx')
  expect(arcade).toContain('canShowArcadeHub(gate, role)')
  expect(arcade).toContain('data-ppg-hub="games"')
  expect(arcade).toContain('data-ppg-arcade-link="true"')
  expect(arcade).toContain('href="/arcade"')
  expect(arcade).toContain('<ArcadeCabinet')
  expect(arcade).toContain('variant="compact"')
  expect(arcade).toContain('orderArcadeGames(games)')
  expect(arcade).toContain('orderedGames.map((game, index) =>')
  expect(arcade).toContain('{copy.heading}')
  expect(arcade).toContain('{copy.intro}')
  expect(arcade).toContain('{copy.enterLabel}')
  expect(arcade).toContain('{copy.practiceNote}')

  const cabinet = read('components/games/ArcadeCabinet.tsx')
  expect(cabinet).toContain('data-ppg-cabinet={game.game_key}')
  expect(cabinet).toContain('data-ppg-game-card={game.game_key}')
  expect(cabinet).toContain('data-ppg-game-link={game.game_key}')
  expect(cabinet).toContain("pathname: '/course/[moduleKey]/game'")
  expect(cabinet).toContain('copy.bestScore')
  expect(cabinet).toContain('copy.notPlayed')
  expect(cabinet).toContain('copy.attemptsCount')
  expect(cabinet).toContain('copy.clearedBadge')
  expect(cabinet).toContain('copy.starsEarned')

  // No new navigation entry was added for the arcade.
  const nav = read('components/Nav.tsx')
  expect(nav).not.toContain('/game')
})

test('the games namespace is in the client message subset and carries Thai copy for every UI state', () => {
  const layout = read('app/[locale]/layout.tsx')
  expect(layout).toContain("'games',")

  const games = thMessages.games as unknown as Record<string, unknown>
  const required = [
    'title',
    'pageLabel',
    'playerLabel',
    'intro',
    'practiceNote',
    'start',
    'previous',
    'next',
    'submit',
    'submitting',
    'submitHint',
    'retry',
    'progress',
    'questionOf',
    'mockSlideLabel',
    'selectionCleared',
    'slideToolboxLabel',
    'slideZonesLabel',
    'slideToolHint',
    'slideZoneDropHint',
    'slideZoneClearHint',
    'slideZonePlaceHint',
    'slideZoneReplaceHint',
    'slideZoneAria',
    'slideZoneAssignedAria',
    'slideZonePlaceAria',
    'slideZoneReplaceAria',
    'slideToolAria',
    'slideToolSelected',
    'slideAssigned',
    'slideCleared',
    'chartTypeLabel',
    'chartTypeAria',
    'chartElementsLabel',
    'chartDataLabel',
    'chartLabelCol',
    'chartValueCol',
    'chartPreviewAria',
    'chartPreviewEmpty',
    'chartPreviewRegionLabel',
    'chartTypeSelected',
    'chartTypeCleared',
    'chartElementOn',
    'chartElementOff',
    'chartElementsNone',
    'stagePreviewLabel',
    'stagePreviewHint',
    'stageTimelineLabel',
    'stageCuePaletteLabel',
    'stageCueHint',
    'stageSlotEmpty',
    'stageSlotDropHint',
    'stageSlotClearHint',
    'stageSlotPlaceHint',
    'stageSlotReplaceHint',
    'stageSlotAria',
    'stageSlotAssignedAria',
    'stageSlotPlaceAria',
    'stageSlotReplaceAria',
    'stageCueAria',
    'stageCueSelected',
    'stageCueAssigned',
    'stageCueCleared',
    'stagePlayPreview',
    'stagePlayAgain',
    'stagePlaying',
    'stagePlayHint',
    'stagePlayStep',
    'stagePlayDone',
    'unsupportedTemplate',
    'itemUnavailable',
    'emptyGame',
    'resultTitle',
    'scoreLabel',
    'starsLabel',
    'correctCount',
    'bestLabel',
    'newBest',
    'attemptsLabel',
    'notPlayedYet',
    'replay',
    'backToChapter',
    'rewardNote',
    'rewardFirstClear',
    'rewardReplay',
    'rewardDailyCap',
    'rewardNotCleared',
    'dailyProgress',
    'alreadyCleared',
    'reviewHeading',
    'reviewCorrect',
    'reviewIncorrect',
    'yourAnswer',
    'correctAnswer',
    'noAnswer',
    'unknownAnswer',
    'explanation',
    'resultLive',
    'roundStarted',
    'entryTitle',
    'entryCta',
    'entryPracticeNote',
    'arcadeTitle',
    'arcadeIntro',
    'arcadePracticeNote',
    'play',
    'playAria',
    'machineLabel',
    'cabinetScreenLabel',
    'bestScore',
    'notPlayed',
    'attemptsCount',
    'clearedBadge',
    'starsEarned',
    'enterArcade',
    'backToArcade',
    'arcadeEmpty',
    'arcadeError',
    'arcadeRetry',
    'arcadeBackHome',
    'arcadeBackCourse',
    'arcadeStaffTitle',
    'arcadeStaffBody',
    'arcadeSummaryLabel',
    'arcadeSummaryPlayed',
    'arcadeSummaryCleared',
    'arcadeSummaryStars',
    'arcadeBackLabel',
    'arcadeCabinetsHeading',
    'unavailableTitle',
    'unavailableBody',
    'unavailableGateBody',
    'unavailableUnauthorizedBody',
    'unavailableSignIn',
    'unavailableNotFoundBody',
    'unavailableNotConfiguredBody',
    'unavailableBack',
    'backToMap',
    'breadcrumbCourse',
    'breadcrumbChapter',
    'modeLabel',
    'modePractice',
    'modePracticeDesc',
    'modePracticeMeta',
    'modeChallenge',
    'modeChallengeDesc',
    'modeChallengeMeta',
    'modeSelectedLive',
    'missionProgress',
    'dotsLabel',
    'dotCorrect',
    'dotWrong',
    'dotCurrent',
    'dotUpcoming',
    'scoreProjection',
    'comboLabel',
    'comboAria',
    'heartsLabel',
    'timerLabelPractice',
    'timerLabelChallenge',
    'soundOnShort',
    'soundOffShort',
    'soundOnLabel',
    'soundOffLabel',
    'soundLabel',
    'mascotIntro',
    'mascotCheckCorrect',
    'mascotCheckWrong',
    'mascotCheckWrongNoHeart',
    'mascotResultWin',
    'mascotResultLose',
    'check',
    'checking',
    'checkHint',
    'checkRetry',
    'checkLiveCorrect',
    'checkLiveWrong',
    'autoFinishHearts',
    'feedbackLabel',
    'feedbackCorrectTitle',
    'feedbackWrongTitle',
    'feedbackCorrectBody',
    'feedbackWrongBody',
    'feedbackNext',
    'feedbackFinish',
    'gradeLabel',
    'resultModeLabel',
    'replayModeLabel',
    'resultAutoFinishHearts',
    'resultAutoFinishHeartsPassed',
    'arcadeRushKicker',
    'arcadeRushTitle',
    'arcadeRushTagline',
    'introMore',
    'rulesLabel',
    'ruleHearts',
    'ruleTimer',
    'ruleFever',
    'trainingCardNote',
    'highScoreTag',
    'startHint',
    'timerSecondsText',
    'timerLabelChallengeLow',
    'timerLowLive',
    'hurry',
    'checkLiveTimeout',
    'feedbackTimeoutTitle',
    'feedbackTimeoutBody',
    'timeoutNote',
    'timeoutAnswer',
    'heartbreakAnswer',
    'mascotCheckTimeout',
    'mascotCheckTimeoutNoHeart',
    'heartLost',
    'feverBadge',
    'feverAria',
    'feverTitle',
    'feverDesc',
    'feverMascot',
    'feverStart',
    'feverEnd',
    'ready',
    'go',
    'missionTag',
    'comboShort',
    'themeSlideClinic',
    'themeChartLab',
    'themeStageCue',
    'pressStartAgain',
    'replayArcade',
    'replayTraining',
    'heroName',
    'heroLevel',
    'enemyBugName',
    'enemyChartName',
    'enemyStageName',
    'enemyBugTaunt',
    'enemyChartTaunt',
    'enemyStageTaunt',
    'enemyAria',
    'enemyStateAria',
    'enemyMoodIdle',
    'enemyMoodAttack',
    'enemyMoodHit',
    'enemyMoodDefeated',
    'bossLabel',
    'battleArenaLabel',
    'battleEnemyHpLabel',
    'battleEnemyHpValue',
    'enemyHpText',
    'battleHeroHeartsLabel',
    'battleLiveAttack',
    'battleLiveEnemyAttack',
    'battleLiveEnemyDefeated',
    'battleLiveDefeat',
    'battleCritical',
    'battleHeartFloat',
    'battleVictoryTitle',
    'battleVictoryBody',
    'battleDefeatTitle',
    'battleDefeatBody',
    'battleFinalBlow',
    'battleResultLabel',
    'themeStorybook',
    'themeCommandDeck',
    'themePuzzleLab',
    'themeEventStage',
    'enemyPlotName',
    'enemyPlotTaunt',
    'enemyCursorName',
    'enemyCursorTaunt',
    'enemyClutterName',
    'enemyClutterTaunt',
    'enemyDiagramName',
    'enemyDiagramTaunt',
    'enemyFrightName',
    'enemyFrightTaunt',
    'storySceneLabel',
    'storySlotsLabel',
    'storyCardsLabel',
    'storyHint',
    'storySlotEmpty',
    'storySlotDropHint',
    'storySlotClearHint',
    'storySlotPlaceHint',
    'storySlotReplaceHint',
    'storySlotAria',
    'storySlotAssignedAria',
    'storySlotPlaceAria',
    'storySlotReplaceAria',
    'storyCardAria',
    'storyCardUsedAria',
    'storyCardSelected',
    'storyAssigned',
    'storyCleared',
    'storyClearAll',
    'storyClearedAll',
    'storyUsedBadge',
    'hotspotRootLabel',
    'hotspotHint',
    'hotspotClear',
    'hotspotClearAria',
    'hotspotSelected',
    'hotspotCleared',
    'hotspotSelectedLabel',
    'hotspotNoneSelected',
    'hotspotSurfaceRibbon',
    'hotspotSurfaceSmartart',
    'hotspotSurfaceTable',
    'hotspotSurfaceDelivery',
    'hotspotSurfaceFallback',
    'hotspotRibbonLabel',
    'hotspotSmartartLabel',
    'hotspotTableLabel',
    'hotspotTableToolbarLabel',
    'hotspotDeliveryLabel',
    'hotspotFallbackLabel',
    'arcadeSummaryTotal',
    'previewBanner',
    'previewRewardNote',
    'rewardPreview',
    'previewHighscoreNote',
    'previewBackLink',
    'previewCabinetNotPlayed',
    'adminPreviewEntry',
    'adminPreviewEntryNote',
  ]
  // Arcade marquee labels that are intentionally English-only stage signifiers.
  const englishArcade = [
    'arcadeRushTitle',
    'arcadeRushKicker',
    'highScoreTag',
    'feverBadge',
    'feverTitle',
    'ready',
    'go',
    'pressStartAgain',
    'comboShort',
    'battleCritical',
    'enemyHpText',
  ]
  for (const key of required) {
    const value = games[key]
    expect(typeof value, `games.${key}`).toBe('string')
    if (!englishArcade.includes(key)) {
      expect(hasThai(String(value)), `games.${key} is Thai`).toBe(true)
    }
    expect(String(value)).not.toContain('...')
  }
  // Game-first mode reframe: Arcade Rush (challenge API mode) and Training
  // (practice API mode), per-mission 15s timer copy, no stale 120s total copy.
  expect(String(games.modeChallenge)).toContain('Arcade Rush')
  expect(String(games.modePractice)).toContain('Training')
  for (const key of ['modeChallengeDesc', 'modeChallengeMeta', 'modePracticeDesc', 'modePracticeMeta', 'intro']) {
    expect(String(games[key]), `games.${key} no 120s total timer`).not.toContain('120')
  }
  expect(String(games.modeChallengeDesc)).toContain('15')
  expect(String(games.timerLabelChallenge)).toContain('{time}')
  expect(String(games.timerSecondsText)).toContain('{time}')
  expect(String(games.checkLiveTimeout)).toContain('{hearts}')
  expect(String(games.feverDesc)).toContain('{count}')
  expect(String(games.feverAria)).toContain('{count}')
  // Copy cleanup: mission wording is unified, dead time-variant keys are
  // gone, and mode labels no longer duplicate the leading mode prefix.
  expect(games.waveLabel).toBeUndefined()
  expect(games.autoFinishTime).toBeUndefined()
  expect(games.resultAutoFinishTime).toBeUndefined()
  expect(games.resultAutoFinishTimePassed).toBeUndefined()
  expect(String(games.missionTag)).toContain('\u0e14\u0e48\u0e32\u0e19')
  expect(String(games.questionOf)).toContain('\u0e14\u0e48\u0e32\u0e19')
  expect(String(games.questionOf)).not.toContain('\u0e02\u0e49\u0e2d')
  expect(String(games.correctCount)).toContain('\u0e14\u0e48\u0e32\u0e19')
  expect(String(games.roundStarted)).not.toContain('\u0e02\u0e49\u0e2d')
  expect(String(games.introMore).length).toBeGreaterThan(0)
  expect(String(games.modeChallenge).startsWith('\u0e42\u0e2b\u0e21\u0e14')).toBe(false)
  expect(String(games.modePractice).startsWith('\u0e42\u0e2b\u0e21\u0e14')).toBe(false)
  const modeLiveText = String(games.modeSelectedLive).replace('{mode}', String(games.modeChallenge))
  expect(modeLiveText.match(/\u0e42\u0e2b\u0e21\u0e14/g) ?? []).toHaveLength(1)
  const resultModeText = `${games.resultModeLabel}: ${games.modeChallenge}`
  expect(resultModeText.match(/\u0e42\u0e2b\u0e21\u0e14/g) ?? []).toHaveLength(1)
  expect(String(games.mascotCheckWrong)).toContain('\u0e2b\u0e31\u0e27\u0e43\u0e08')
  expect(String(games.mascotCheckWrongNoHeart)).not.toContain('\u0e2b\u0e31\u0e27\u0e43\u0e08')
  expect(String(games.mascotCheckTimeoutNoHeart)).not.toContain('\u0e2b\u0e31\u0e27\u0e43\u0e08')
  expect(String(games.timerLowLive)).toContain('{time}')
  expect(String(games.timeoutAnswer).length).toBeGreaterThan(0)
  expect(String(games.heartbreakAnswer).length).toBeGreaterThan(0)
  expect(String(games.heartbreakAnswer)).not.toBe(String(games.unknownAnswer))
  expect(String(games.heartbreakAnswer)).not.toBe(String(games.timeoutAnswer))
  expect(String(games.timeoutNote)).not.toBe(String(games.feedbackTimeoutBody))
  const gameLeaves: string[] = []
  const collectLeaves = (value: unknown) => {
    if (typeof value === 'string') gameLeaves.push(value)
    else if (value && typeof value === 'object') {
      for (const child of Object.values(value as Record<string, unknown>)) collectLeaves(child)
    }
  }
  collectLeaves(games)
  for (const value of gameLeaves) {
    expect(value).not.toContain('\u0e40\u0e27\u0e1f')
    expect(value).not.toContain('\u0e42\u0e2b\u0e21\u0e14 \u0e42\u0e2b\u0e21\u0e14')
  }
  // Unused copies were removed; the duplicate games.metadata copy is gone
  // while metadata.pages.game stays the route metadata source.
  expect(games.positionLabel).toBeUndefined()
  expect(games.entryBest).toBeUndefined()
  expect(games.metadata).toBeUndefined()
  // The old dashboard-only catalog copy was replaced by the arcade lobby keys.
  expect(games.dashboardHeading).toBeUndefined()
  expect(games.dashboardCta).toBeUndefined()
  expect(games.dashboardIntro).toBeUndefined()
  // Old quiz-review template copy was replaced by the interactive mini-game copy.
  for (const oldKey of [
    'chooseOne',
    'orderHint',
    'orderMoved',
    'moveUp',
    'moveDown',
    'chartSeriesLabel',
    'chartAxisXLabel',
    'chartAxisYLabel',
    'reviewElements',
  ]) {
    expect(games[oldKey], `games.${oldKey} removed`).toBeUndefined()
  }
  // Interactive intro copy describes tools/charts/cues, not a quiz question.
  expect(String(games.intro)).not.toContain('\u0e15\u0e2d\u0e1a\u0e04\u0e33\u0e16\u0e32\u0e21')
  const stageEffect = games.stageEffect as Record<string, string>
  for (const effect of ['fade', 'slide', 'zoom', 'pop', 'pulse', 'exit']) {
    expect(typeof stageEffect[effect], `stageEffect.${effect}`).toBe('string')
    expect(hasThai(stageEffect[effect]), `stageEffect.${effect} is Thai`).toBe(true)
  }
  const bands = games.resultBands as Record<string, string>
  for (const band of ['not_cleared', 'cleared', 'two_stars', 'three_stars']) {
    expect(typeof bands[band], `resultBands.${band}`).toBe('string')
    expect(hasThai(bands[band])).toBe(true)
  }
  const checkErrors = games.checkErrors as Record<string, string>
  for (const key of [
    'unauthorized',
    'gateClosed',
    'denied',
    'invalid',
    'notFound',
    'notConfigured',
    'network',
    'generic',
  ]) {
    expect(typeof checkErrors[key], `checkErrors.${key}`).toBe('string')
    expect(hasThai(checkErrors[key]), `checkErrors.${key} is Thai`).toBe(true)
    expect(checkErrors[key]).not.toContain('gate_closed')
  }
  const errors = games.errors as Record<string, string>
  for (const key of [
    'unauthorized',
    'gateClosed',
    'denied',
    'invalid',
    'notFound',
    'conflict',
    'rateLimited',
    'notConfigured',
    'network',
    'generic',
  ]) {
    expect(typeof errors[key], `errors.${key}`).toBe('string')
    expect(hasThai(errors[key]), `errors.${key} is Thai`).toBe(true)
    expect(errors[key]).not.toContain('gate_closed')
    expect(errors[key]).not.toContain('not-configured')
  }
  // gateClosed no longer repeats the word before: one occurrence only.
  const duplicateWord = errors.gateClosed.match(/\u0e01\u0e48\u0e2d\u0e19/g) ?? []
  expect(duplicateWord).toHaveLength(1)
  // Copy polish: the gate body states the precondition once, and the
  // dashboard intro reads as a complete sentence ("is a practice exercise").
  const gateBefore = String(games.unavailableGateBody).match(/\u0e01\u0e48\u0e2d\u0e19/g) ?? []
  expect(gateBefore).toHaveLength(1)
  expect(String(games.arcadePracticeNote)).toContain(
    '\u0e40\u0e1b\u0e47\u0e19\u0e41\u0e1a\u0e1a\u0e1d\u0e36\u0e01\u0e2b\u0e31\u0e14\u0e40\u0e17\u0e48\u0e32\u0e19\u0e31\u0e49\u0e19',
  )
  // Distinct empty-game copy (not the per-item unavailable line).
  expect(games.emptyGame).not.toBe(games.itemUnavailable)
  const pages = thMessages.metadata.pages as Record<string, { title: string; description: string }>
  expect(hasThai(pages.game?.title)).toBe(true)
  expect(hasThai(pages.game?.description)).toBe(true)
  expect(hasThai(pages.arcade?.title)).toBe(true)
  expect(hasThai(pages.arcade?.description)).toBe(true)
  expect(pages.arcade?.title).not.toBe(pages.game?.title)
  expect(hasThai(pages.adminArcade?.title)).toBe(true)
  expect(hasThai(pages.adminArcade?.description)).toBe(true)
  expect(pages.adminArcade?.title).not.toBe(pages.arcade?.title)
})

test('game components are client-safe, token-only and never compute a score; validation is shared', () => {
  const dir = `${base}/components/games`
  const files = walk(dir).map((file) => file.slice(base.length + 1))
  expect(files).toEqual(
    expect.arrayContaining([
      'components/games/GamePlayer.tsx',
      'components/games/SlideClinicItem.tsx',
      'components/games/ChartLabItem.tsx',
      'components/games/StageCueItem.tsx',
      'components/games/gameReview.ts',
      'components/games/gameValidation.ts',
      'components/games/ArcadeHubSection.tsx',
      'components/games/ArcadeCabinet.tsx',
      'components/games/arcadeLobby.ts',
      'components/games/MascotReaction.tsx',
      'components/games/GameConfetti.tsx',
      'components/games/useGameSound.ts',
      'components/games/GameEnemy.tsx',
      'components/games/BattleStage.tsx',
      'components/games/StoryOrderItem.tsx',
      'components/games/HotspotItem.tsx',
      'components/games/gameIdentity.ts',
    ]),
  )
  for (const oldFile of ['SlideDoctorItem.tsx', 'QuickMatchItem.tsx', 'OrderUpItem.tsx']) {
    expect(files).not.toContain(`components/games/${oldFile}`)
  }
  for (const file of files.filter((name) => name.endsWith('.tsx'))) {
    const src = read(file)
    expect(findAdHocColors(src, 'ts'), file).toEqual([])
  }
  for (const clientFile of [
    'GamePlayer.tsx',
    'SlideClinicItem.tsx',
    'ChartLabItem.tsx',
    'StageCueItem.tsx',
    'MascotReaction.tsx',
    'GameConfetti.tsx',
    'useGameSound.ts',
    'GameEnemy.tsx',
    'BattleStage.tsx',
    'StoryOrderItem.tsx',
    'HotspotItem.tsx',
  ]) {
    const src = read(`components/games/${clientFile}`)
    expect(src, clientFile).toMatch(/^\s*['"]use client['"]/)
    expect(findAdHocColors(src, 'ts'), clientFile).toEqual([])
  }
  const slide = read('components/games/SlideClinicItem.tsx')
  expect(slide).toContain('formatSlideClinicAnswer')
  expect(slide).toContain('gameSlideClinicPayload')
  expect(slide).toContain('draggable')
  expect(slide).toContain('onDrop')
  expect(slide).toContain('aria-pressed')
  const chart = read('components/games/ChartLabItem.tsx')
  expect(chart).toContain('formatChartLabAnswer')
  expect(chart).toContain('gameChartLabPayload')
  expect(chart).toContain('role="img"')
  // The horizontal-scroll preview wrapper is a focusable, named region.
  expect(chart).toContain('data-ppg-chart-preview-wrap="true"')
  expect(chart).toContain('role="region"')
  expect(chart).toContain("aria-label={t('chartPreviewRegionLabel')}")
  expect(chart).toContain('tabIndex={0}')
  const stage = read('components/games/StageCueItem.tsx')
  expect(stage).toContain('formatStageCueAnswer')
  expect(stage).toContain('gameStageCuePayload')
  expect(stage).toContain('draggable')
  expect(stage).toContain('aria-pressed')
  expect(stage).toContain('stagePlayStep')
  expect(stage).toContain('object_key')
  expect(stage).toContain('scrollIntoView')
  expect(stage).toContain('stageSlotReplaceHint')
  expect(slide).toContain('slideZoneReplaceHint')
  expect(stage).toContain('stageSlotPlaceHint')
  const story = read('components/games/StoryOrderItem.tsx')
  expect(story).toContain('formatStoryOrderAnswer')
  expect(story).toContain('gameStoryOrderPayload')
  expect(story).toContain('parseStoryOrderAnswer')
  expect(story).toContain('draggable')
  expect(story).toContain('onDrop')
  expect(story).toContain('aria-pressed')
  expect(story).toContain('role="list"')
  expect(story).toContain('scrambleCards')
  expect(story).toContain('storySlotReplaceHint')
  const hotspot = read('components/games/HotspotItem.tsx')
  expect(hotspot).toContain('formatHotspotAnswer')
  expect(hotspot).toContain('gameHotspotPayload')
  expect(hotspot).toContain('parseHotspotAnswer')
  expect(hotspot).toContain('aria-pressed')
  expect(hotspot).toContain('data-ppg-hotspot-ribbon')
  expect(hotspot).toContain('data-ppg-hotspot-smartart')
  expect(hotspot).toContain('data-ppg-hotspot-table')
  expect(hotspot).toContain('data-ppg-hotspot-delivery')
  expect(hotspot).toContain('data-ppg-hotspot-fallback')
  expect(hotspot).toContain('HotspotGlyph')
  const identity = read('components/games/gameIdentity.ts')
  expect(identity).toContain('gameEnemyForGame')
  expect(identity).toContain("'plot'")
  expect(identity).toContain("'cursor'")
  expect(identity).toContain("'clutter'")
  expect(identity).toContain("'diagram'")
  expect(identity).toContain("'fright'")
  expect(identity).toContain('gameThemeFor')
  const review = read('components/games/gameReview.ts')
  expect(review).toContain('describeGameAnswer')
  expect(review).toContain('parseSlideClinicAnswer')
  expect(review).toContain('parseChartLabAnswer')
  expect(review).toContain('parseStageCueAnswer')
  expect(review).toContain('parseStoryOrderAnswer')
  expect(review).toContain('parseHotspotAnswer')
  const player = read('components/games/GamePlayer.tsx')
  expect(player).toContain("fetch(submitEndpoint")
  expect(player).toContain("fetch(checkEndpoint")
  expect(player).toContain("'/api/games/submit'")
  expect(player).toContain("'/api/games/check'")
  expect(player).toContain("'/api/admin/arcade/submit'")
  expect(player).toContain("'/api/admin/arcade/check'")
  expect(player).toContain('if (!isPreview) router.refresh()')
  expect(player).toContain('mode,')
  expect(player).toContain('gameScoreForProgress')
  expect(player).toContain('gameWrongPlaceholderAnswer')
  expect(player).toContain('isGameCheckOkPayload')
  expect(player).toContain('gameGradeForScore')
  // Grade thresholds live in the shared lib/games contract, never in the UI.
  expect(player).not.toMatch(/score\s*>=\s*(?:900|800|700)/)
  expect(player).not.toMatch(/<h3\s+ref=\{feedbackRef\}/)
  expect(player).toMatch(/<h2\s+ref=\{feedbackRef\}/)
  expect(player).toContain('useGameSound')
  expect(player).toContain('MascotReaction')
  expect(player).toContain('GameConfetti')
  expect(player).toContain('duration_ms')
  expect(player).toContain('gameAnswerSyntaxValid')
  expect(player).toContain('isGameAnswerComplete')
  expect(player).toContain('gameResultBand')
  expect(player).toContain('validateGameStart')
  expect(player).toContain('isGameSubmitOkPayload')
  expect(player).toContain('emptyGame')
  expect(player).toContain('unknownAnswer')
  expect(player).toContain('heartbreakAnswer')
  expect(player).toContain('router.refresh()')
  expect(player).toContain('SlideClinicItem')
  expect(player).toContain('ChartLabItem')
  expect(player).toContain('StageCueItem')
  expect(player).toContain('StoryOrderItem')
  expect(player).toContain('HotspotItem')
  expect(player).toContain('gameEnemyForGame')
  expect(player).toContain('gameThemeFor')
  expect(player).toContain('GAME_THEME_LABEL_KEYS')
  expect(player).not.toContain('formatOrderAnswer')
  expect(player).not.toContain('parseOrderAnswer')
  expect(player).not.toContain('SlideDoctorItem')
  expect(player).not.toContain('QuickMatchItem')
  expect(player).not.toContain('OrderUpItem')
  for (const oldTemplate of ['slide_doctor', 'quick_match', 'order_up']) {
    expect(player).not.toContain(oldTemplate)
  }
  // The client never imports the server scorer or computes a score locally.
  expect(player).not.toContain('lib/sup/')
  expect(player).not.toContain('ppg_game_submit')
  expect(player).not.toContain('0.7 *')
  expect(player).not.toContain('0.1 *')
  const guard = read('components/games/gameValidation.ts')
  expect(guard).toContain("export { gameGradeForScore, type GameGrade } from '../../lib/games'")
  expect(guard).not.toMatch(/score\s*>=\s*(?:900|800|700)/)
  expect(guard).toContain('isGameSubmitOkPayload')
  expect(guard).toContain('validateGameStart')
  expect(guard).toContain('gameAnswerSyntaxValid')
  expect(guard).toContain('isValidGameAnswer')
  expect(guard).toContain('isGameAnswerComplete')
  expect(guard).toContain('gameSlideClinicPayload')
  expect(guard).toContain('gameChartLabPayload')
  expect(guard).toContain('gameStageCuePayload')
  expect(guard).toContain('gameStoryOrderPayload')
  expect(guard).toContain('gameHotspotPayload')
  expect(guard).toContain('parseStoryOrderAnswer')
  expect(guard).toContain('parseHotspotAnswer')
  expect(guard).not.toContain('readGameChoiceOptions')
  expect(guard).not.toContain('readGameOrderCards')
  const catalog = read('lib/sup/gameCatalog.ts')
  expect(catalog.startsWith("import 'server-only'")).toBe(true)
  expect(catalog).toContain("rpc('ppg_game_catalog'")
  expect(catalog).toContain('p_chapter_key')
})

test('game CSS is token-only (strict colour scan), 44px targets, focus-visible, reduced motion, forced-colors and responsive', () => {
  const css = read('app/styles/components.css')
  const start = css.indexOf('Learning Arcade (GAME-03/GAME-04)')
  expect(start).toBeGreaterThan(-1)
  const block = css.slice(start)
  expect(findAdHocColors(block, 'css')).toEqual([])
  for (const selector of [
    '.ppg-game-card',
    '.ppg-game-list-link',
    '.ppg-game-btn',
    '.ppg-game-slide-frame',
    '.ppg-game-slide-zone',
    '.ppg-game-slide-tool',
    '.ppg-game-chart-type',
    '.ppg-game-chart-el-toggle',
    '.ppg-game-chart-preview',
    '.ppg-game-stage-preview',
    '.ppg-game-stage-object',
    '.ppg-game-stage-slot',
    '.ppg-game-stage-cue',
    '.ppg-game-story',
    '.ppg-game-story-scene',
    '.ppg-game-story-slot',
    '.ppg-game-story-card',
    '.ppg-game-story-clear',
    '.ppg-game-story-arrow',
    '.ppg-game-hotspot',
    '.ppg-game-hotspot-head',
    '.ppg-game-hotspot-button',
    '.ppg-game-hotspot-ribbon',
    '.ppg-game-hotspot-ribbon-tab',
    '.ppg-game-hotspot-smartart',
    '.ppg-game-hotspot-card',
    '.ppg-game-hotspot-table',
    '.ppg-game-hotspot-table-mock',
    '.ppg-game-hotspot-delivery',
    '.ppg-game-hotspot-fallback',
    '.ppg-game-hotspot-clear',
    '.ppg-cabinet-theme',
    '.ppg-game-error',
    '.ppg-game-review-item',
    '.ppg-game-hud',
    '.ppg-game-mode-card',
    '.ppg-game-mascot',
    '.ppg-game-feedback',
    '.ppg-game-grade',
    '.ppg-game-sound-toggle',
    '.ppg-game-confetti',
    '.ppg-game-marquee',
    '.ppg-game-marquee-title',
    '.ppg-game-rule-chip',
    '.ppg-game-timer-ring',
    '.ppg-game-fever-badge',
    '.ppg-game-fever',
    '.ppg-game-fx',
    '.ppg-game-theme-fx',
    '.ppg-game-ready',
    '.ppg-game-wave-tag',
    '.ppg-game-theme-tag',
    '.ppg-game-btn-start',
    '.ppg-game-btn-replay',
    '.ppg-game-boss-preview',
    '.ppg-game-battle',
    '.ppg-game-battle-stage',
    '.ppg-game-battle-hp',
    '.ppg-game-battle-hearts',
    '.ppg-game-enemy',
    '.ppg-game-enemy-svg',
    '.ppg-game-battle-projectile',
    '.ppg-game-battle-float',
    '.ppg-game-battle-banner',
    '.ppg-game-battle-final-blow',
    '.ppg-cabinet',
    '.ppg-cabinet-marquee',
    '.ppg-cabinet-screen',
    '.ppg-cabinet-deck',
    '.ppg-cabinet-play',
    '.ppg-cabinet--compact',
    '.ppg-arcade-hero',
    '.ppg-arcade-grid',
    '.ppg-arcade-enter',
  ]) {
    expect(block, selector).toContain(selector)
  }
  for (const oldSelector of [
    '.ppg-game-option',
    '.ppg-game-order-card',
    '.ppg-game-order-btn',
    '.ppg-game-radio',
  ]) {
    expect(block, oldSelector).not.toContain(oldSelector)
  }
  for (const target of [
    '.ppg-game-slide-zone',
    '.ppg-game-slide-tool',
    '.ppg-game-chart-type',
    '.ppg-game-chart-el-toggle',
    '.ppg-game-stage-slot',
    '.ppg-game-stage-cue',
    '.ppg-game-story-slot',
    '.ppg-game-story-card',
    '.ppg-game-story-clear',
    '.ppg-game-hotspot-button',
    '.ppg-game-hotspot-clear',
    '.ppg-game-btn',
    '.ppg-cabinet-play',
    '.ppg-arcade-enter',
  ]) {
    expect(block).toMatch(new RegExp(`${target.replace('.', '\\.')}\\s*\\{[^}]*min-height:\\s*44px`))
  }
  for (const target of ['.ppg-game-mode-card', '.ppg-game-sound-toggle']) {
    expect(block).toMatch(new RegExp(`${target.replace('.', '\\.')}\\s*\\{[^}]*min-height:\\s*44px`))
  }
  expect(block).toMatch(
    /\.ppg-game-player \.ppg-link,\s*\.ppg-page-wrap\[data-ppg-game-unavailable\] \.ppg-link\s*\{[^}]*min-height:\s*44px/,
  )
  expect(block).toMatch(/\.ppg-arcade-page \.ppg-link\s*\{[^}]*min-height:\s*44px/)
  expect(block).toContain(':focus-visible')
  expect(block).toContain('prefers-reduced-motion')
  expect(block).toContain('@media (forced-colors: active)')
  expect(block).toContain(".ppg-game-slide-tool[aria-pressed='true']")
  expect(block).toContain(".ppg-game-stage-cue[aria-pressed='true']")
  expect(block).toContain(".ppg-game-story-card[aria-pressed='true']")
  expect(block).toContain(".ppg-game-hotspot-button[aria-pressed='true']")
  expect(block).toContain(".ppg-game-round[data-ppg-game-theme='storybook']")
  expect(block).toContain(".ppg-game-theme-fx[data-ppg-game-theme-fx='command_deck']")
  expect(block).toContain(".ppg-game-theme-fx[data-ppg-game-theme-fx='puzzle_lab']")
  expect(block).toContain(".ppg-game-theme-fx[data-ppg-game-theme-fx='event_stage']")
  expect(block).toContain(".ppg-game-intro[data-ppg-game-theme='storybook'] .ppg-game-marquee")
  expect(block).toContain(".ppg-game-enemy[data-ppg-enemy='plot']")
  expect(block).toContain(".ppg-game-enemy[data-ppg-enemy='cursor']")
  expect(block).toContain(".ppg-game-enemy[data-ppg-enemy='clutter']")
  expect(block).toContain(".ppg-game-enemy[data-ppg-enemy='diagram']")
  expect(block).toContain(".ppg-game-enemy[data-ppg-enemy='fright']")
  expect(block).toContain('@keyframes ppg-game-chart-bar-grow')
  expect(block).toContain('@keyframes ppg-game-effect-exit')
  expect(block).toContain('@keyframes ppg-game-mission-in')
  expect(block).toContain('@keyframes ppg-game-flame-pulse')
  expect(block).toContain('@keyframes ppg-game-mascot-jump')
  expect(block).toContain('@keyframes ppg-game-confetti-fall')
  expect(block).toContain('@keyframes ppg-arcade-screen-glow')
  expect(block).toContain('@keyframes ppg-game-screen-shake')
  expect(block).toContain('@keyframes ppg-game-ready-go')
  expect(block).toContain('@keyframes ppg-game-fever-badge-pulse')
  expect(block).toContain('@keyframes ppg-game-theme-spin')
  expect(block).toContain('@keyframes ppg-game-theme-ecg')
  expect(block).toContain('@keyframes ppg-game-theme-bookmark')
  expect(block).toContain('@keyframes ppg-game-story-card-snap')
  expect(block).toContain('@keyframes ppg-game-enemy-hit')
  expect(block).toContain('@keyframes ppg-game-enemy-attack')
  expect(block).toContain('@keyframes ppg-game-battle-hero-lunge')
  expect(block).toContain('@keyframes ppg-game-battle-projectile-hero')
  expect(block).toContain('@keyframes ppg-game-battle-projectile-enemy')
  expect(block).toContain('@keyframes ppg-game-battle-float-up')
  expect(block).toContain('@keyframes ppg-game-battle-heart-float')
  expect(block).toContain('@keyframes ppg-game-battle-fever-aura')
  expect(block).toContain('@keyframes ppg-game-battle-final-blow')
  expect(block).toContain("@media (min-width: 720px)")
  expect(block).toContain('var(--ppg-')
  expect(block).toMatch(/@media \(min-width: 700px\)/)
  expect(block).toMatch(/@media \(max-width: 480px\)/)

  // Chart SVG keeps readable labels on 320/390 phones via a min-width inside
  // a horizontal-scroll preview wrapper, with larger viewBox font sizes. The
  // scroll wrapper is keyboard-focusable (axe scrollable-region-focusable).
  expect(block).toMatch(/\.ppg-game-chart-preview\s*\{[^}]*overflow-x:\s*auto/)
  expect(block).toMatch(/\.ppg-game-chart-preview:focus-visible\s*\{[^}]*outline:/)
  expect(block).toMatch(/\.ppg-game-chart-svg\s*\{[^}]*min-width:\s*380px/)
  // Sticky HUD sits below the sticky topbar on desktop and mobile.
  expect(block).toMatch(/\.ppg-game-hud\s*\{[^}]*--ppg-game-hud-top:\s*74px/)
  expect(block).toMatch(/\.ppg-game-hud\s*\{[^}]*top:\s*var\(--ppg-game-hud-top\)/)
  expect(block).toMatch(
    /@media \(max-width: 1023px\)\s*\{\s*\.ppg-game-hud\s*\{\s*--ppg-game-hud-top:\s*116px;/,
  )
  // Sound toggle pressed = sound enabled; muted draws the dashed face.
  expect(block).toContain(".ppg-game-sound-toggle[aria-pressed='false']")
  expect(block).not.toContain(".ppg-game-sound-toggle[aria-pressed='true']")
  // Compact replay mode selector reuses the radio-card vocabulary.
  expect(block).toContain('.ppg-game-replay-mode')
  expect(block).toContain('.ppg-game-modes--compact')
  expect(block).toContain('.ppg-game-mode-card--compact')
  expect(block).toMatch(/\.ppg-game-chart-title\s*\{[^}]*font-size:\s*16px/)
  expect(block).toMatch(/\.ppg-game-chart-axis-title\s*\{[^}]*font-size:\s*13px/)
  expect(block).toMatch(/\.ppg-game-chart-datalabel\s*\{[^}]*font-size:\s*13px/)

  // Arcade Rush QA: READY/GO <=400ms, compact mobile HUD/intro, contrast-safe
  // low-time motion, sticky below-topbar HUD offset and Chart Lab empty fit.
  expect(block).toMatch(/\.ppg-game-ready-word--ready\s*\{[^}]*160ms/)
  expect(block).toMatch(/\.ppg-game-ready-word--go\s*\{[^}]*animation:\s*ppg-game-ready-go\s+220ms\s+180ms/)
  expect(block).toMatch(/\.ppg-game-ready\s*\{[^}]*pointer-events:\s*auto/)
  expect(block).not.toContain('@keyframes ppg-game-hurry-blink')
  expect(block).not.toContain('@keyframes ppg-game-timer-pulse')
  expect(block).toContain('@keyframes ppg-game-timer-ring-pulse')
  expect(block).toContain('@keyframes ppg-game-hurry-pulse')
  expect(block).toMatch(/\.ppg-game-heart-on\s*\{[^}]*color:\s*var\(--ppg-pink-500\)/)
  expect(block).toMatch(/\.ppg-game-heart-off\s*\{[^}]*color:\s*var\(--ppg-muted\)/)
  expect(block).toMatch(/\.ppg-game-round\[data-ppg-game-paused='true'\] \.ppg-game-theme-fx > span\s*\{[^}]*animation-play-state:\s*paused/)
  expect(block).toMatch(/\.ppg-game-chart-preview \.ppg-game-chart-svg\[data-ppg-chart-preview-type='none'\]\s*\{[^}]*min-width:\s*0/)
  expect(block).toMatch(/\.ppg-game-chart-preview \.ppg-game-chart-placeholder\s*\{[^}]*font-size:\s*26px/)
  const compactStart = block.indexOf('@media (max-width: 640px)')
  expect(compactStart).toBeGreaterThan(-1)
  const compactBlock = block.slice(compactStart, block.indexOf('@media (forced-colors: active)'))
  expect(compactBlock).toMatch(/\.ppg-game-dots\s*\{[^}]*display:\s*none/)
  expect(compactBlock).toMatch(/\.ppg-game-sound-text\s*\{[^}]*display:\s*none/)
  expect(compactBlock).toMatch(/\.ppg-game-hud-label\s*\{[^}]*clip:\s*rect/)
  expect(compactBlock).toContain('.ppg-game-combo-short')
  expect(compactBlock).toContain('.ppg-game-combo-full')
  expect(compactBlock).toMatch(/\.ppg-game-intro-cta\s*\{[^}]*position:\s*sticky/)
  expect(compactBlock).toMatch(/\.ppg-game-mode-section \.ppg-game-mode-desc\s*\{[^}]*clip:/)

  // Forced colors: containers never opt out; descendants are mapped explicitly.
  expect(block).not.toContain('forced-color-adjust: none')
  const forcedStart = block.indexOf('@media (forced-colors: active)')
  const forcedBlock = block.slice(forcedStart, block.indexOf('@media (prefers-reduced-motion: reduce)'))
  for (const token of ['ButtonText', 'ButtonFace', 'Highlight', 'CanvasText', 'Canvas']) {
    expect(forcedBlock, token).toContain(token)
  }
  expect(forcedBlock).toMatch(
    /\.ppg-game-hud,\s*\.ppg-game-feedback,\s*\.ppg-game-mode-card,\s*\.ppg-game-mode-card--rush,[^{]*\{[^}]*background-image:\s*none/,
  )
  for (const selector of [
    '.ppg-game-stage-scene-title',
    '.ppg-game-stage-preview-hint',
    '.ppg-game-stage-object',
    '.ppg-game-slide-zone-chip-label',
    '.ppg-game-stage-slot-chip-label',
    '.ppg-game-chart-placeholder',
    '.ppg-game-story-slot-label',
    '.ppg-game-story-card-text',
    '.ppg-game-hotspot-button',
    '.ppg-game-hotspot-label',
    '.ppg-cabinet-theme',
  ]) {
    expect(forcedBlock, selector).toContain(selector)
  }

  // Reduced motion: the effect-class rule is overridden by attribute specificity.
  const reducedStart = block.indexOf('@media (prefers-reduced-motion: reduce)')
  const printStart = block.indexOf('@media print')
  const reducedBlock = block.slice(reducedStart, printStart)
  expect(forcedBlock).toContain('.ppg-game-hud')
  expect(forcedBlock).toContain('.ppg-game-confetti')
  expect(forcedBlock).toContain('.ppg-cabinet')
  expect(forcedBlock).toContain('.ppg-cabinet-screen')
  expect(forcedBlock).toContain('.ppg-cabinet-play')
  expect(forcedBlock).toContain('.ppg-arcade-enter')
  expect(reducedBlock).toContain('.ppg-game-confetti')
  expect(reducedBlock).toMatch(/\.ppg-game-confetti\s*\{[^}]*display:\s*none/)
  expect(reducedBlock).toContain('.ppg-game-mascot .ppg-game-mascot-img')
  expect(reducedBlock).toContain(
    ".ppg-game-timer[data-ppg-game-timer-low='true'] .ppg-game-timer-ring",
  )
  expect(reducedBlock).toContain('.ppg-game-sound-toggle')
  expect(reducedBlock).toContain('.ppg-game-fx')
  expect(reducedBlock).toContain('.ppg-game-fever-particles')
  expect(reducedBlock).toContain('.ppg-game-ready')
  expect(reducedBlock).toContain('.ppg-game-battle-float')
  expect(reducedBlock).toContain('.ppg-game-battle-projectile')
  expect(reducedBlock).toContain('.ppg-game-battle-impact')
  expect(reducedBlock).toMatch(/\.ppg-game-enemy \.ppg-game-enemy-svg/)
  expect(reducedBlock).toMatch(/\.ppg-game-battle-hp-fill\s*\{[^}]*transition:\s*none/)
  expect(reducedBlock).toContain('.ppg-game-battle-hero-img')
  expect(reducedBlock).toContain('.ppg-game-boss-preview .ppg-game-enemy-svg')
  expect(reducedBlock).toMatch(/\.ppg-game-fx,\s*\.ppg-game-fever-particles,\s*\.ppg-game-ready\s*\{[^}]*display:\s*none/)
  expect(reducedBlock).toMatch(/\.ppg-game-round\[data-ppg-game-shake='true'\]/)
  expect(forcedBlock).toContain('.ppg-game-marquee')
  expect(forcedBlock).toContain('.ppg-game-fever-badge')
  expect(forcedBlock).toContain('.ppg-game-theme-fx')
  expect(forcedBlock).toContain('.ppg-game-battle')
  expect(forcedBlock).toContain('.ppg-game-battle-hp-fill')
  expect(forcedBlock).toContain('.ppg-game-enemy-part-body')
  expect(forcedBlock).toContain('.ppg-game-boss-preview')
  expect(forcedBlock).toContain('.ppg-game-battle-banner')
  expect(reducedBlock).toContain('.ppg-game-stage-object[data-ppg-stage-effect]')
  expect(reducedBlock).toContain('.ppg-game-story-card')
  expect(reducedBlock).toContain('.ppg-game-hotspot-button')
  expect(reducedBlock).toMatch(/\.ppg-game-chart-line\s*\{[^}]*stroke-dashoffset:\s*0/)
  expect(reducedBlock).toContain('.ppg-cabinet-screen::before')
  expect(reducedBlock).toContain('.ppg-cabinet-play')

  // Print: overrides stage preview/object/hint to light tokens + ink text.
  const printBlock = block.slice(printStart)
  expect(printBlock).toContain('.ppg-game-stage-object[data-ppg-stage-effect]')
  expect(printBlock).toMatch(/\.ppg-game-chart-line\s*\{[^}]*stroke-dashoffset:\s*0/)
  expect(printBlock).toMatch(/\.ppg-game-stage-preview\s*\{[^}]*background-color:\s*var\(--ppg-bg-surface\)/)
  expect(printBlock).toMatch(/\.ppg-game-stage-object\s*\{[^}]*background-color:\s*var\(--ppg-cream\)/)
  expect(printBlock).toMatch(/\.ppg-game-stage-object\s*\{[^}]*color:\s*var\(--ppg-fg-heading\)/)
  expect(printBlock).toMatch(/\.ppg-game-stage-preview-hint\s*\{[^}]*color:\s*var\(--ppg-muted\)/)
  expect(printBlock).toContain('.ppg-cabinet-screen')
  expect(printBlock).toMatch(/\.ppg-cabinet-marquee,\s*\.ppg-cabinet-screen\s*\{[^}]*background-color:\s*var\(--ppg-bg-surface\)/)
  expect(printBlock).toContain('.ppg-game-theme-fx')
  expect(printBlock).toContain('.ppg-game-ready')
  expect(printBlock).toContain('.ppg-game-marquee')
  expect(printBlock).toContain('.ppg-game-battle-float')
  expect(printBlock).toContain('.ppg-game-battle-projectile')
  expect(printBlock).toContain('.ppg-game-boss-preview')
  expect(printBlock).toContain('.ppg-game-battle-banner')
  expect(printBlock).toContain('.ppg-game-story-scene')
  expect(printBlock).toContain('.ppg-game-hotspot-button')
  expect(printBlock).toContain('.ppg-cabinet-theme')
  expect(printBlock).toMatch(/\.ppg-game-boss-preview\s*\{[^}]*background-color:\s*var\(--ppg-bg-surface\)/)
})
