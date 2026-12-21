/**
 * PERF-01: layout-reserving loading skeletons.
 *
 * The old Suspense fallbacks were a single line of text, so the footer and the
 * page frame moved as soon as real content streamed in (CLS up to 0.15 on the
 * mobile chapter). These skeletons keep the same page-wrap cadence and reserve
 * heights close to the final surfaces; the CSS (`.ppg-skeleton*` in
 * `app/styles/quest-console.css`) also keeps main tall enough that the footer
 * starts below the initial viewport on mobile.
 *
 * Pure markup, no hooks/server APIs: renderable in the loading.tsx route
 * boundaries, in route Suspense fallbacks, and in the component tests.
 */
export type SkeletonVariant = 'page' | 'course' | 'module' | 'lesson' | 'panel'

export interface PageSkeletonProps {
  variant?: SkeletonVariant
  /** Accessible status copy (existing fallbackSuspense strings). */
  label?: string
}

export function PageSkeleton({ variant = 'page', label }: PageSkeletonProps) {
  // The `panel` variant reserves an inline staff panel (no page-wrap, no
  // viewport-height reservation) so an inner dashboard Suspense boundary does
  // not flash a full-page skeleton inside the already-rendered page.
  const className =
    variant === 'panel'
      ? 'ppg-panel ppg-skeleton-panel'
      : `ppg-page-wrap ppg-skeleton ppg-skeleton-${variant}`
  return (
    <div
      className={className}
      data-ppg-skeleton={variant}
      aria-busy="true"
      role={label ? 'status' : undefined}
      aria-label={label}
    >
      <div className="ppg-skeleton-head" aria-hidden="true">
        <span className="ppg-skeleton-title" />
        <span className="ppg-skeleton-sub" />
      </div>
      {variant === 'lesson' ? (
        <div className="ppg-skeleton-lesson-grid" aria-hidden="true">
          <span className="ppg-skeleton-index">
            <span className="ppg-skeleton-line" />
            <span className="ppg-skeleton-line" />
            <span className="ppg-skeleton-line" />
            <span className="ppg-skeleton-line" />
            <span className="ppg-skeleton-line" />
          </span>
          <span className="ppg-skeleton-reader" />
        </div>
      ) : null}
      {variant === 'course' ? (
        <div className="ppg-skeleton-grid ppg-skeleton-course-grid" aria-hidden="true">
          {Array.from({ length: 9 }).map((_, index) => (
            <span className="ppg-skeleton-card ppg-skeleton-card-tall" key={index} />
          ))}
        </div>
      ) : null}
      {variant === 'module' ? (
        <>
          <div className="ppg-skeleton-grid ppg-skeleton-track-grid" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <span className="ppg-skeleton-card" key={index} />
            ))}
          </div>
          <div className="ppg-skeleton-grid" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <span className="ppg-skeleton-card" key={index} />
            ))}
          </div>
        </>
      ) : null}
      {variant === 'page' ? (
        <>
          <span className="ppg-skeleton-hero" aria-hidden="true" />
          <div className="ppg-skeleton-grid" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <span className="ppg-skeleton-card" key={index} />
            ))}
          </div>
        </>
      ) : null}
      {variant === 'panel' ? (
        <div className="ppg-skeleton-grid" aria-hidden="true">
          {Array.from({ length: 5 }).map((_, index) => (
            <span className="ppg-skeleton-card" key={index} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
