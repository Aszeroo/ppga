import type { Metadata } from 'next'
import { Suspense } from 'react'

import { getLocale, getTranslations } from 'next-intl/server'
import { Link, type AppHref } from '../../lib/i18n/routing'

import { readGateViaTable } from '../../lib/sup/prettest'
import { readPosttestState, readFinalTestState } from '../../lib/sup/posttest'
import { readSurveyState } from '../../lib/sup/survey'
import { readXpSummaryViaRpc } from '../../lib/sup/xp'
import { readCourseMapViaRpc } from '../../lib/sup/curriculum'
import { readHubRowsViaTables } from '../../lib/sup/hub'
import { readChapterProgressData } from '../../lib/sup/chapterProgress'
import { readOwnProfile } from '../../lib/sup/profile'
import { readAttendanceOverview } from '../../lib/sup/attendance'
import { checkDatabaseConnectivity } from '../../lib/sup/health'
import { listPublishedGames } from '../../lib/sup/gameCatalog'
import { canShowArcadeHub } from '../../lib/arcadeAccess'
import { ArcadeHubSection } from '../../components/games/ArcadeHubSection'
import {
  buildHubView,
  type HubStateLine,
  type HubViewModel,
} from '../../lib/dashboardHub'
import { buildRosterProgress, chapterCleared, type ChapterProgress, type LoopAction } from '../../lib/chapterProgress'
import { XPBar } from '../../components/XPBar'
import { ProgressBar } from '../../components/ProgressBar'
import { Badge } from '../../components/Badge'
import { Icon, type IconName } from '../../components/Icon'
import { RewardCelebration } from '../../components/RewardCelebration'
import { StatusPill } from '../../components/StatusPill'
import { PageSkeleton } from '../../components/Skeleton'

/**
 * Ticket #8 dashboard (the home): the next action per state, always shown
 * (#13 story) - a Learner without consent sees the respectful explanation
 * and no access to the Pre-Test; a consenting un-submitted Learner sees
 * the Pre-Test screen only; a submitted (or audited-override) Learner sees
 * the Course. The gate status rides the DATABASE's own flags + the
 * response's own `submitted_at` under the CALLER's JWT + RLS - the UI's
 * state machine speaks the same authority the content gate reads at the row
 * level, never a hidden UI. `force-dynamic` because the page reads the gate
 * through the session JWT - `next build` must never pre-render someone
 * else's gate state.
 *
 * Ticket #43 (#41 stage 2): inside the Shell, the LEARNER's dashboard is the
 * game-hub next-action screen - ONE primary CTA (the `.ppg-cta` face as of
 * #52, carrying the `data-ppg-cta` primary marker) chosen by `pickPrimaryCta` off
 * the SAME server reads the old screen spoke (gate → Pre-Test → Course;
 * Post-Test → Survey), and a compact player-status summary: Level, XP,
 * progress toward the next Level, course progress (the learner's own
 * `complete` Mission rows over the modules the map showed), earned badges
 * (the awards), and the current Mission (the highest-OPEN module's, linked).
 * PPGA #85 removed the retired submission-status, review CTA and feedback
 * cards from this screen. ZERO fabricated data - every value is a row/RPC the
 * server already owns; a missing datum renders NO row. Rank never renders
 * here (the Leaderboard destination owns it). Teacher/Admin keep the
 * utilitarian legacy screen (the issue: full 8-bit framing is LEARNER
 * surfaces only).
 */
export const dynamic = 'force-dynamic'

/** The learner's next-action card: the state lines the old screen spoke
 * (`deriveNextActionLines` - same statuses, same details) + the ONE primary
 * CTA. PPGA #52: the V3 next-mission hero (the gallery's `#s-dash` mission
 * hero - the 6px-pink gradient card), the ONE primary action riding the
 * `.ppg-cta` face with the `data-ppg-cta` primary marker (exactly one per
 * context - the AC's binding rule). The CTA's text is EXACTLY the label (the
 * journey's `toHaveText` reads it verbatim - decoration never rides the CTA). */
interface NextActionViewProps {
  tCopy: (key: string) => string
  lines: HubStateLine[]
  action: LoopAction | null
  actionLabel: string | null
  explanation: string | null
  /** The chapter Knowledge Mission quick link while the mission is pending. */
  missionLink: { href: AppHref; label: string } | null
}

function HubNextActionView({ tCopy, lines, action, actionLabel, explanation, missionLink }: NextActionViewProps) {
  return (
    <section aria-label={tCopy('nextAction')} data-ppg-hub="next-action" className="ppg-hub-hero">
      <div className="ppg-hero-main">
        <h1 className="ppg-heading ppg-heading-text ppg-hero-title">{tCopy('nextAction')}</h1>
        {lines.map((line) => (
          <p className="ppg-card-text ppg-state-line" key={line.key}>
            {tCopy(line.key)}
          </p>
        ))}
        {explanation ? <p className="ppg-card-text ppg-state-line">{explanation}</p> : null}
      </div>
      <div className="ppg-hero-actions">
        {action && action.href && actionLabel ? (
          <p className="ppg-hero-cta-row">
            {/** The ONE primary CTA of the CAI loop: the login submit's
             * `.ppg-cta` face as a link (the class carries the focus ring +
             * reduced-motion rules). */}
            <Link className="ppg-cta" data-ppg-cta="primary" href={action.href as never}>
              {actionLabel}
            </Link>
          </p>
        ) : null}
        {missionLink ? (
          <p className="ppg-hero-cta-row">
            <Link className="ppg-link" data-ppg-mission-link="true" href={missionLink.href}>
              {missionLink.label}
            </Link>
          </p>
        ) : null}
      </div>
    </section>
  )}

/** The copy closures every hub row needs (bilingual text + locale pick). */
interface HubCopy {
  tCopy: (key: string) => string
  htCopy: (key: string) => string
  pick: (th: string, en: string) => string
}

/**
 * The compact player-status summary - PPGA #52: the gallery's `#s-dash`
 * status row (the gold XP panel + the white `card strip lift` cards: course
 * progress, achievements, the current Mission). PPGA #85 removed the
 * submission-status and feedback cards: the worksheet journey is retired, so
 * the dashboard never promises a file submission or a Teacher review. Every
 * row prop is EITHER real view data or null (a missing datum renders no card:
 * zero fabricated data). The row types ride the view model (ONE declaration
 * in `dashboardHub`, no re-typed twins here). Rank stays on the Leaderboard
 * destination, never here. Each row is its own tiny component: the presence
 * decision has one guard, and the grid is a branchless list of cards.
 */
interface StatusViewProps {
  copy: HubCopy
  xp: HubViewModel['xp']
  badges: HubViewModel['badges']
  progress: HubViewModel['chapterProgress']
}

function XpRow({ copy, xp }: { copy: HubCopy; xp: StatusViewProps['xp'] }) {
  if (!xp) return null
  // Level N runs from (N-1)*100 to N*100, so the pair is the learner's real
  // position in the level; the old `totalXp / xpToNext` printed the remaining
  // XP as the denominator ("2300 / 100").
  return (
    <div className="ppg-xp-panel">
      <p className="ppg-xp-panel-row">
        <span>
          <Icon name="star" size={14} className="ppg-inline-icon" />
          {copy.htCopy('level')} {xp.level}
        </span>
        <span>
          <Icon name="bolt" size={14} className="ppg-inline-icon" />
          {copy.htCopy('progress')} {xp.totalXp} / {xp.level * 100} {copy.htCopy('xpUnit')}
        </span>
      </p>
      <XPBar xp={xp.totalXp} level={xp.level} />
    </div>
  )
}

function ProgressRow({ copy, progress }: { copy: HubCopy; progress: StatusViewProps['progress'] }) {
  if (!progress) return null
  return (
    <div className="ppg-status-card ppg-strip-top">
      <h3 className="ppg-status-card-title">
        <Icon name="book" size={16} className="ppg-inline-icon" />
        {copy.tCopy('courseProgress')}
      </h3>
      <p className="ppg-status-card-value">
        {progress.completed} / {progress.total}
      </p>
      <ProgressBar value={progress.progressPct} label={copy.tCopy('courseProgress')} />
    </div>
  )
}

function BadgesRow({ copy, badges }: { copy: HubCopy; badges: StatusViewProps['badges'] }) {
  if (!badges) return null
  return (
    <div className="ppg-status-card ppg-strip-top">
      <h3 className="ppg-status-card-title">
        <Icon name="trophy" size={16} className="ppg-inline-icon" />
        {copy.htCopy('badge')}
      </h3>
      <p className="ppg-status-card-value">
        {badges.map((b) => (
          // PPGA #51: the V3 HUD is chip-only (XP + LV), so the earned badge's
          // observable moved here - the award row's own `badge_key` rides the
          // chip as a marker (the `data-ppg-xp-event` PK-marker idiom: server-
          // authored data rendered as a stable test seam, never a fake).
          <span key={b.badge_key} data-ppg-badge={b.badge_key}>
            <Badge text={copy.pick(b.label_th, b.label_en)} tone="success" />
          </span>
        ))}
      </p>
    </div>
  )
}

/** The nine-node course path: the game map in one row on desktop and a
 * swipeable track on phones. Every module is a real course-map row; a locked
 * node is a plain block, never a dead link. */
function QuestPath({ modules, chapters, chapterReadOk, currentOrder, allDone, copy, pick }: {
  modules: NonNullable<Awaited<ReturnType<typeof readCourseMapViaRpc>>['modules']>
  chapters: readonly ChapterProgress[]
  chapterReadOk: boolean
  currentOrder: number
  allDone: boolean
  copy: HubCopy
  pick: (th: string, en: string) => string
}) {
  const tCopy = copy.tCopy
  return (
    <section aria-label={tCopy('questPathLabel')} className="ppg-quest-card" data-ppg-quest-path="true">
      <div className="ppg-quest-head">
        <h2 className="ppg-heading ppg-heading-text">{tCopy('questPathLabel')}</h2>
        {currentOrder > 0 ? (
          <p className="ppg-card-text">
            <Icon name="flag" size={14} className="ppg-inline-icon" />{' '}
            {tCopy('chapterCurrent')} {currentOrder}
          </p>
        ) : null}
      </div>
      <ol className="ppg-quest-path">
        {modules.map((module) => {
          const chapter = chapters.find((c) => c.chapter_key === module.module_key)
          const cleared = chapter ? chapterCleared(chapter) : false
          const state = !chapterReadOk
            ? (allDone ? 'done' : module.lock_state === 'open' ? 'current' : 'locked')
            : cleared
              ? 'done'
              : module.lock_state === 'open'
                ? 'current'
                : 'locked'
          const stateLabel =
            state === 'done' ? tCopy('chapterStatus.passed') : state === 'current' ? tCopy('questCurrent') : tCopy('questLocked')
          const title = pick(module.title_th, module.title_en)
          const body = (
            <>
              <span className="ppg-quest-dot" aria-hidden="true">{String(module.order_index).padStart(2, '0')}</span>
              <span className="ppg-quest-title">{title}</span>
              <span className="ppg-quest-state">{stateLabel}</span>
            </>
          )
          return (
            <li className="ppg-quest-node" data-ppg-quest-state={state} key={module.module_key}>
              {state === 'locked'
                ? <span className="ppg-quest-link" aria-disabled="true">{body}</span>
                : (
                  <Link
                    className="ppg-quest-link"
                    href={{ pathname: '/course/[moduleKey]' as const, params: { moduleKey: module.module_key } }}
                  >
                    {body}
                  </Link>
                )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function HubStatusView({ copy, xp, badges, progress }: StatusViewProps) {
  return (
    <section aria-label={copy.tCopy('statusLabel')} data-ppg-hub="status">
      <h2 className="ppg-heading ppg-heading-text ppg-hub-status-title">{copy.tCopy('statusLabel')}</h2>
      <XpRow copy={copy} xp={xp} />
      <div className="ppg-hub-grid">
        <ProgressRow copy={copy} progress={progress} />
        <BadgesRow copy={copy} badges={badges} />
      </div>
    </section>
  )
}

/** The learner hub: the ONE place the dashboard reads (the gate, the close
 * reads, the Course map, the hub rows, XP, the chapter attempt stream and the
 * Final Test aggregate - the caller's JWT + RLS throughout). Every decision
 * lives in the pure `buildHubView` / `chapterProgress` functions, the
 * components only render. */
async function LearnerHub({ role }: { role: string | null | undefined }) {
  const t = await getTranslations('home')
  const tM = await getTranslations('mission')
  const tG = await getTranslations('games')
  const ht = await getTranslations('header')
  const tR = await getTranslations('reward')
  const locale = await getLocale()
  const [gate, posttest, survey, map, rows, xp, chapterData, finalTest] = await Promise.all([
    readGateViaTable(),
    readPosttestState(),
    readSurveyState(),
    readCourseMapViaRpc(),
    readHubRowsViaTables(),
    readXpSummaryViaRpc(),
    readChapterProgressData(),
    readFinalTestState(),
  ])
  // GAME-04: the arcade catalog is read ONLY for a learner whose gate is
  // open (Pre-Test submitted or audited override) - an unconsented or
  // pre-test-pending learner never sees game links that would dead-end.
  const arcadeEligible = canShowArcadeHub(gate, role)
  const games = arcadeEligible ? await listPublishedGames() : null
  const publishedGames = games?.status === 'ok' ? (games.games ?? []) : []
  const view = buildHubView({
    gate,
    posttest,
    survey,
    map,
    rows,
    xp,
    chapterAttempts: chapterData.status === 'ok' ? { status: 'ok', rows: chapterData.attempts } : { status: chapterData.status },
    finalTest,
  })
  const pick = (th: string, en: string) => (locale === 'th' ? th : en)
  const tRaw = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const action = view.nextAction
  const chapterTitle = pick(action?.chapterTitleTh ?? '', action?.chapterTitleEn ?? '')
  const actionValues = { chapter: chapterTitle, n: String(action?.chapterOrder ?? '') }
  // The primary CTA keeps its semantics (the chapter overview while the
  // Mission is pending); this secondary link goes straight to the chapter's
  // Knowledge Mission on the same state the loop reads.
  const missionLink =
    action?.kind === 'chapter-lessons' && action.chapterKey
      ? {
          href: {
            pathname: '/course/[moduleKey]/mission' as const,
            params: { moduleKey: action.chapterKey },
          },
          label: tM('overviewLink'),
        }
      : null
  const modules = map.status === 'ok' ? map.modules ?? [] : []
  return (
    <div className="ppg-page-wrap">
      <HubNextActionView
        tCopy={(key) => t(key as never)}
        lines={view.lines.filter(
          (line) => !['states.gateOpen', 'states.closeLocked', 'states.closeDone'].includes(line.key),
        )}
        action={action}
        actionLabel={action ? tRaw(action.labelKey, actionValues) : null}
        explanation={action?.explanationKey ? tRaw(action.explanationKey, actionValues) : null}
        missionLink={missionLink}
      />
      {/** LEARN-03/LEARN-05: stable secondary access to the close objectives
       * AND the Pre-Test receipt for a learner past the gate, including a
       * completed learner whose loop has no primary CTA left. The primary CTA
       * stays the single `.ppg-cta` action; these links never replace it and
       * never fake an unlock (the target routes enforce their own gates). */}
      {gate.status === 'ok' && (gate.submitted || gate.override) ? (
        <nav aria-label={t('loop.finalLinksLabel')} className="ppg-state-line" data-ppg-hub="final-links">
          <Link className="ppg-link" href="/pre-test" data-ppg-pretest-link="true">
            {t('loop.pretestLink')}
          </Link>
          {' · '}
          <Link className="ppg-link" href="/post-test" data-ppg-final-test-link="true">
            {t('loop.finalTestLink')}
          </Link>
          {' · '}
          <Link className="ppg-link" href="/survey" data-ppg-survey-link="true">
            {t('loop.surveyLink')}
          </Link>
        </nav>
      ) : null}
      {modules.length > 0 ? (
        <QuestPath
          modules={modules}
          chapters={view.chapters}
          chapterReadOk={view.chapters.length > 0}
          currentOrder={view.currentChapter?.order_index ?? 0}
          allDone={view.currentChapter === null && view.chapters.length > 0}
          copy={{ tCopy: (key) => t(key as never), htCopy: (key) => ht(key as never), pick }}
          pick={pick}
        />
      ) : null}
      <ArcadeHubSection
        gate={gate}
        role={role}
        games={publishedGames}
        copy={{
          heading: tG('arcadeTitle'),
          intro: tG('arcadeIntro'),
          enterLabel: tG('enterArcade'),
          practiceNote: tG('arcadePracticeNote'),
          cabinet: {
            machineLabel: tG('machineLabel'),
            screenLabel: tG('cabinetScreenLabel'),
            play: tG('play'),
            playAria: tG('playAria'),
            bestScore: tG('bestScore'),
            notPlayed: tG('notPlayed'),
            attemptsCount: tG('attemptsCount'),
            clearedBadge: tG('clearedBadge'),
            starsEarned: tG('starsEarned'),
            themeLabels: {
              slide_clinic: tG('themeSlideClinic'),
              chart_lab: tG('themeChartLab'),
              stage_cue: tG('themeStageCue'),
              storybook: tG('themeStorybook'),
              command_deck: tG('themeCommandDeck'),
              puzzle_lab: tG('themePuzzleLab'),
              event_stage: tG('themeEventStage'),
            },
          },
        }}
      />
      <HubStatusView
        copy={{ tCopy: (key) => t(key as never), htCopy: (key) => ht(key as never), pick }}
        xp={view.xp}
        badges={view.badges}
        progress={view.chapterProgress}
      />
      {/* #53: the level-up celebration - the hub is the ONLY page that reads
          the derived level, so it owns the LEVEL section. The first observed
          level is recorded as a baseline and never celebrated; the popup
          speaks a witnessed INCREASE only, with the server's own number.
          No `.ppg-cta` / no success-tone pill / no hub-scoped marker: the
          CTA count and `expectBadge`'s gates are untouched. */}
      <RewardCelebration
        level={view.xp?.level ?? null}
        copy={{ title: tR('title'), dismiss: tR('dismiss'), levelLabel: ht('level') }}
      />
    </div>
  )
}

/** One destination card: icon, title, optional description, one arrow. */
interface StaffCard {
  key: string
  href: string
  icon: IconName
  title: string
  description?: string
}

function StaffCard({ card }: { card: StaffCard }) {
  return (
    <Link className="ppg-action-card" href={card.href as never} data-ppg-staff-card={card.key}>
      <span className="ppg-action-icon" aria-hidden="true">
        <Icon name={card.icon} size={22} />
      </span>
      <span className="ppg-action-body">
        <span className="ppg-action-title">{card.title}</span>
        {card.description ? <span className="ppg-action-desc">{card.description}</span> : null}
      </span>
      <span className="ppg-action-arrow" aria-hidden="true">
        <Icon name="play" size={14} />
      </span>
    </Link>
  )
}

/** The teacher's class snapshot: real roster counts plus the saved-session
 * count. Every number is a row the staff read already returns. */
async function TeacherSnapshot() {
  const t = await getTranslations('home')
  const tp = await getTranslations('teacherProgress')
  const [data, overview] = await Promise.all([
    readChapterProgressData({ roster: true }),
    readAttendanceOverview(),
  ])
  if (data.status !== 'ok') {
    return (
      <section aria-label={t('classSnapshot')} className="ppg-panel">
        <h2 className="ppg-panel-title">{t('classSnapshot')}</h2>
        <p className="ppg-state-line">{tp(`states.${data.status === 'not-configured' ? 'notConfigured' : data.status}` as never)}</p>
      </section>
    )
  }
  const chapters = (data.modules ?? []).map((m) => ({
    chapter_key: m.module_key,
    order_index: m.order_index,
    title_th: m.title_th,
    title_en: m.title_en,
    open: true,
  }))
  const roster = buildRosterProgress(
    data.learners ?? [],
    chapters,
    data.attempts ?? [],
    data.missions ?? [],
    data.responses ?? [],
    data.retries ?? [],
  )
  const stats = [
    { key: 'learners', label: t('learnersCount'), value: roster.length },
    { key: 'cleared', label: t('clearedAll'), value: roster.filter((l) => l.cleared === l.total && l.total > 0).length },
    { key: 'notStarted', label: t('notStarted'), value: roster.filter((l) => l.cleared === 0).length },
    { key: 'final', label: t('finalTaken'), value: roster.filter((l) => l.final_test?.completed).length },
    { key: 'sessions', label: t('sessionsCount'), value: overview.sessions.length },
  ]
  const latest = overview.sessions[0]
  return (
    <section aria-label={t('classSnapshot')} className="ppg-panel" data-ppg-class-snapshot="true">
      <div className="ppg-panel-head">
        <h2 className="ppg-panel-title">{t('classSnapshot')}</h2>
        {latest ? (
          <p className="ppg-panel-note">
            {t('latestSession')}: {latest.session_date} · {latest.present_count} {t('learnersCount')}
          </p>
        ) : null}
      </div>
      <div className="ppg-stat-grid">
        {stats.map((stat) => (
          <div className="ppg-stat" data-ppg-stat={stat.key} key={stat.key}>
            <span className="ppg-stat-value">{stat.value}</span>
            <span className="ppg-stat-label">{stat.label}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

async function AdminHealthPill() {
  const t = await getTranslations('health')
  const result = await checkDatabaseConnectivity()
  const pill =
    result.status === 'ok'
      ? { tone: 'success' as const, label: t('statusOk') }
      : result.status === 'error'
        ? { tone: 'error' as const, label: t('statusDown') }
        : { tone: 'warning' as const, label: t('statusNotConfigured') }
  return <StatusPill tone={pill.tone} label={pill.label} />
}

/** The Teacher/Admin overview: a role hero, role quick actions, and grouped
 * destinations. Learner gates never render here. */
async function StaffHome({ role }: { role: 'teacher' | 'admin' }) {
  const tShell = await getTranslations('shell')
  const tProgress = await getTranslations('teacherProgress')
  const tHealth = await getTranslations('health')
  const tNav = await getTranslations('nav')
  const tHome = await getTranslations('home')
  const tAdmin = await getTranslations('admin')
  const tLeaderboard = await getTranslations('leaderboard')
  const tAtt = await getTranslations('attendance')

  const roleTitle = role === 'admin' ? tShell('userAdmin') : tShell('userTeacher')
  const progressCard: StaffCard = {
    key: 'progress',
    href: '/teacher/progress',
    icon: 'chart',
    title: tProgress('title'),
    description: tProgress('sub'),
  }
  const healthCard: StaffCard = {
    key: 'health',
    href: '/health',
    icon: 'health',
    title: role === 'admin' ? tNav('health') : tHealth('systemTitle'),
    description: tHealth('systemSub'),
  }
  const attendanceCard: StaffCard = {
    key: 'attendance',
    href: '/teacher/attendance',
    icon: 'clock',
    title: tAtt('title'),
    description: tAtt('sub'),
  }
  const commonCards: StaffCard[] = [
    {
      key: 'leaderboard',
      href: '/leaderboard',
      icon: 'medal',
      title: tHome('linkLeaderboard'),
      description: tLeaderboard('weekSub'),
    },
    { key: 'profile', href: '/profile', icon: 'user', title: tNav('profile') },
  ]

  if (role === 'teacher') {
    return (
      <div className="ppg-page-wrap" data-ppg-hub="staff" data-ppg-staff-role={role}>
        <section aria-label={roleTitle} className="ppg-console-hero">
          <div>
            <h1 className="ppg-heading ppg-heading-text ppg-hero-title">{roleTitle}</h1>
            <p className="ppg-card-text ppg-state-line">{tProgress('sub')}</p>
          </div>
        </section>

        <section aria-label={tHome('quickActions')} className="ppg-console-section">
          <h2 className="ppg-heading ppg-heading-text ppg-hub-status-title">{tHome('quickActions')}</h2>
          <div className="ppg-action-grid">
            <StaffCard card={attendanceCard} />
            <StaffCard card={progressCard} />
            <StaffCard
              card={{
                key: 'students',
                href: '/teacher/students',
                icon: 'users',
                title: tNav('students'),
              }}
            />
          </div>
        </section>

        <Suspense fallback={<PageSkeleton variant="panel" label={tHome('fallbackSuspense')} />}>
          <TeacherSnapshot />
        </Suspense>

        <section aria-label={tNav('groupAccount')} className="ppg-console-section">
          <h2 className="ppg-heading ppg-heading-text ppg-hub-status-title">{tNav('groupAccount')}</h2>
          <div className="ppg-action-grid">
            {commonCards.map((card) => <StaffCard key={card.key} card={card} />)}
          </div>
        </section>
      </div>
    )
  }

  const groups: Array<{ key: string; label: string; cards: StaffCard[] }> = [
    { key: 'teaching', label: tNav('groupTeaching'), cards: [progressCard, attendanceCard] },
    {
      key: 'content',
      label: tNav('groupContent'),
      cards: [
        {
          key: 'publication',
          href: '/admin/publication',
          icon: 'book',
          title: tNav('coursePublication'),
          description: tAdmin('publication.sub'),
        },
        { key: 'export', href: '/admin/export', icon: 'package', title: tNav('adminExport') },
      ],
    },
    {
      key: 'system',
      label: tNav('groupSystem'),
      cards: [
        {
          key: 'users',
          href: '/admin/users',
          icon: 'users',
          title: tNav('adminUsers'),
          description: tAdmin('users.sub'),
        },
        { key: 'provisioning', href: '/admin/provisioning', icon: 'inbox', title: tNav('adminProvisioning') },
        { key: 'audit', href: '/admin/audit', icon: 'audit', title: tNav('adminAudit') },
        healthCard,
      ],
    },
    { key: 'account', label: tNav('groupAccount'), cards: commonCards },
  ]

  return (
    <div className="ppg-page-wrap" data-ppg-hub="staff" data-ppg-staff-role={role}>
      <section aria-label={roleTitle} className="ppg-console-hero">
        <div>
          <h1 className="ppg-heading ppg-heading-text ppg-hero-title">{roleTitle}</h1>
          <p className="ppg-card-text ppg-state-line">{tAdmin('heading')}</p>
        </div>
        <Suspense fallback={null}>
          <AdminHealthPill />
        </Suspense>
      </section>

      {groups.map((group) => (
        <section aria-label={group.label} className="ppg-console-section" key={group.key}>
          <h2 className="ppg-heading ppg-heading-text ppg-hub-status-title">{group.label}</h2>
          <div className="ppg-action-grid">
            {group.cards.map((card) => <StaffCard key={card.key} card={card} />)}
          </div>
        </section>
      ))}
    </div>
  )
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('metadata')
  return {
    title: t('pages.home.title'),
    description: t('pages.home.description'),
  }
}

export default async function HomePage() {
  const t = await getTranslations('home')
  const profile = await readOwnProfile()
  const role = profile.status === 'ok' ? profile.row?.role : undefined
  return (
    <Suspense fallback={<PageSkeleton variant="page" label={t('fallbackSuspense')} />}>
      <>
        {role === 'learner' ? (
          <LearnerHub role={role} />
        ) : (
          <StaffHome role={role === 'admin' ? 'admin' : 'teacher'} />
        )}
      </>
    </Suspense>
  )
}
