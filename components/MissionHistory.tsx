/**
 * Knowledge Mission attempt history — the append-only score table. The
 * database stores the outcome as `pass | fail`; the learner sees the
 * localized Thai outcome labels in BOTH the cell and the row's accessible
 * name, so no raw English diagnostic ever reaches the surface.
 */
export interface MissionHistoryAttempt {
  attempt_seq: number
  score_pct: number
  outcome: string
}

export interface MissionHistoryLabels {
  /** The section + table heading (`mission.historySection`). */
  heading: string
  attempt: string
  score: string
  outcome: string
  pass: string
  fail: string
}

export function missionOutcomeLabel(
  outcome: string,
  labels: Pick<MissionHistoryLabels, 'pass' | 'fail'>,
): string {
  return outcome === 'pass' ? labels.pass : labels.fail
}

export interface MissionHistoryProps {
  attempts: readonly MissionHistoryAttempt[]
  labels: MissionHistoryLabels
}

export function MissionHistory({ attempts, labels }: MissionHistoryProps) {
  return (
    <section aria-label={labels.heading}>
      <h2 className="ppg-list-title">{labels.heading}</h2>
      <div className="ppg-table-wrap">
        <table className="ppg-table">
          <thead>
            <tr>
              <th scope="col">{labels.attempt}</th>
              <th scope="col">{labels.score}</th>
              <th scope="col">{labels.outcome}</th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((attempt) => {
              const outcomeLabel = missionOutcomeLabel(attempt.outcome, labels)
              return (
                <tr
                  key={`${attempt.attempt_seq}-${attempt.outcome}`}
                  data-ppg-mission-outcome={attempt.outcome}
                  aria-label={`${labels.attempt} ${attempt.attempt_seq}, ${attempt.score_pct}%, ${labels.outcome} ${outcomeLabel}`}
                >
                  <td>{attempt.attempt_seq}</td>
                  <td>{attempt.score_pct}</td>
                  <td>{outcomeLabel}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
