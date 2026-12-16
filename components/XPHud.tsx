import { readXpSummaryViaRpc, type XpSummaryState } from '../lib/sup/xp'

import { getTranslations } from 'next-intl/server'

/**
 * Ticket #51: the V3 HUD chips — the gallery's `.xp` gold XP chip + `.lv` LV
 * chip (the `XPHud` keeps the #10/#41 data spine verbatim): the Level/XP
 * values are the `ppg_xp_summary` read — the learner's own XP ledger DERIVED
 * (total = the SUM; level = floor(total/100)+1; xp-to-next = level*100 -
 * total) — no fake numbers (the state is the ledger's read, never a client
 * count). The `header.progress` copy line keeps the real
 * `xp / xpToNext` numbers at every width (story #9: the learner never loses
 * bearings; the responsive sweep reads exactly this copy).
 *
 * The V3 design sheet's HUD is chip-only (the progress bar + the earned-badge
 * chips ride the dashboard cards — stage #52); the header's chips + the copy
 * line keep the REAL state with the same loading/empty/error copy
 * (`header.states.*`). The star icon + `XP` + `LV` are the design sheet's literal
 * marks (the `lv`/`xp` allowlist in `scripts/validate-thai.py`); the
 * announcement stays the full `header.level` label on the chip.
 *
 * The LV chip's `ppg-ring` pulse + the strip pixels ride `app/globals.css`
 * (tokens only — zeroed under `prefers-reduced-motion`); state is never
 * colour-alone: every chip carries its text + the ARIA label.
 */
export async function XPHud({ summary: provided }: { summary?: XpSummaryState } = {}) {
  const t = await getTranslations('header')
  const summary = provided ?? (await readXpSummaryViaRpc())
  const xp = summary.totalXp ?? 0
  const level = summary.level ?? 1
  // `ppg_xp_summary` levels are 100 XP wide: level N runs from (N-1)*100 to
  // N*100. Printing total over the REMAINING XP (xp_to_next) read "2300 /
  // 100"; the pair below is the real position inside the current level.
  const levelThreshold = level * 100
  return (
    <section aria-label={t('label')} className="ppg-hud">
      {summary.status === 'ok' ? (
        <>
          <span className="ppg-xp-chip">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
              <path d="M12 2.5l2.9 6.2 6.6.7-5 4.5 1.5 6.6-6-3.4-6 3.4 1.5-6.6-5-4.5 6.6-.7z" />
            </svg>{' '}
            {xp} {t('xpUnit')}
          </span>
          <span className="ppg-level-chip" role="img" aria-label={`${t('level')} ${level}`}>
            <i className="ppg-level-chip-label">{t('levelChip')}</i>
            <b className="ppg-level-chip-number">{level}</b>
          </span>
          {/* The full sentence is the accessible name; the visible row stays
           * numbers-only so the header keeps one row at every width. */}
          <span
            className="ppg-hud-progress"
            role="note"
            aria-label={`${t('progress')} ${xp} / ${levelThreshold}`}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
              <path d="M13 2L4 14h6l-1 8 9-12h-6z" />
            </svg>{' '}
            {xp} / {levelThreshold}
          </span>
        </>
      ) : null}
      {summary.status === 'not-configured' ? <span>{t('states.notConfigured')} {summary.detail}</span> : null}
      {summary.status === 'unauthorized' ? <span>{t('states.unauthorized')} {summary.detail}</span> : null}
      {summary.status === 'error' ? <span>{t('states.error')} {summary.detail}</span> : null}
    </section>
  )
}
