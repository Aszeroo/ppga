'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

import { useTranslations } from 'next-intl'

import {
  clampSlideIndex,
  readStoredIndex,
  sessionStorageOrNull,
  slideStorageKey,
  stepSlideIndex,
  writeStoredIndex,
} from '../lib/persistPosition'

/**
 * Chapter slide gallery.
 *
 * The owner's unit decks are exported as one WebP per page and catalogued in
 * `ppg_lesson_slides`. This component is the reader: one large slide, a
 * scrollable thumbnail strip, and explicit previous/next controls. It never
 * autoplays.
 *
 * The large image carries its intrinsic width/height plus a CSS
 * `aspect-ratio`, so the viewer box is reserved before the WebP arrives (no
 * layout shift). Thumbnails below the first are `loading="lazy"`. The slide
 * catalog carries no separate thumbnail path, so thumbnails reuse the same
 * public WebP URL (the browser shares the cached response with the viewer).
 * No smaller variant is claimed unless the storage operator supplies one.
 *
 * State:
 * - Navigation uses functional updates through pure clamp/step helpers, so
 *   two clicks or arrow presses in the same tick both advance (never a stale
 *   closure) and both ends stop without wrapping.
 * - The current slide is remembered in `sessionStorage` per module and
 *   restored after mount (never during the first render, so hydration stays
 *   identical to the server HTML).
 * - A failed image or a missing Storage base URL shows an accessible alert
 *   with a retry button (when a URL exists) that appends a cache-busting
 *   query so the browser retries the request. No `<img>` is rendered with an
 *   empty `src`.
 *
 * Keyboard: ArrowLeft / ArrowRight move the gallery while focus is anywhere
 * inside it. The thumbnail strip is a labelled, focusable scroll region and
 * the active thumbnail is scrolled into view after mount or interaction
 * (never on the initial paint). Both ends are disabled (never wrapping) so
 * the control state matches what a screen reader is told. The current
 * thumbnail is marked with `aria-current`, and the visible slide counter is a
 * polite live region.
 */

export interface SlideGallerySlide {
  storage_path: string
  alt_th: string
  alt_en: string
}

interface SlideGalleryProps {
  moduleKey: string
  slides: SlideGallerySlide[]
  locale: 'th' | 'en'
}

const SLIDE_WIDTH = 1600
const SLIDE_HEIGHT = 893

function slideUrl(path: string) {
  const base = process.env.NEXT_PUBLIC_SUP_URL
  if (!base || !path) return ''
  return `${base}/storage/v1/object/public/ppg-lesson-slides/${path}`
}

export function SlideGallery({ moduleKey, slides, locale }: SlideGalleryProps) {
  const t = useTranslations('slides')
  const [index, setIndex] = useState(0)
  const [hydrated, setHydrated] = useState(false)
  const [failedPaths, setFailedPaths] = useState<Record<string, true>>({})
  const [attempts, setAttempts] = useState<Record<string, number>>({})
  const activeThumbRef = useRef<HTMLButtonElement>(null)
  const storageKey = slideStorageKey(moduleKey)
  const total = slides.length
  const safeIndex = clampSlideIndex(index, total)
  const lastScrollIndexRef = useRef(safeIndex)
  const current = total > 0 ? slides[safeIndex] : undefined
  const alt = current ? (locale === 'th' ? current.alt_th : current.alt_en) : ''
  const atStart = safeIndex === 0
  const atEnd = safeIndex === total - 1

  // Restore the reader's slide after mount (never during SSR/hydration, so
  // the first client render matches the server HTML). sessionStorage is
  // per-tab: refresh and back/forward keep the position; a fresh tab starts
  // at slide 1.
  useEffect(() => {
    const restored = readStoredIndex(sessionStorageOrNull(), storageKey, total)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount restore keeps hydration deterministic
    if (restored !== null) setIndex(restored)
    setHydrated(true)
  }, [storageKey, total])

  useEffect(() => {
    if (!hydrated || total <= 0) return
    writeStoredIndex(sessionStorageOrNull(), storageKey, safeIndex)
  }, [hydrated, safeIndex, storageKey, total])

  // Bring the active thumbnail into view only when the slide changes after
  // mount / a reader interaction, never on the initial paint (no hydration
  // scroll jump, including StrictMode's repeated effect setup).
  useEffect(() => {
    if (lastScrollIndexRef.current === safeIndex) return
    lastScrollIndexRef.current = safeIndex
    const active = activeThumbRef.current
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
    }
  }, [safeIndex])

  function commitIndex(update: (currentIndex: number) => number) {
    setIndex((currentIndex) => clampSlideIndex(update(clampSlideIndex(currentIndex, total)), total))
  }

  function goTo(next: number) {
    commitIndex(() => next)
  }

  function stepBy(delta: number) {
    commitIndex((currentIndex) => stepSlideIndex(currentIndex, delta, total))
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (total <= 0) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      stepBy(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      stepBy(1)
    }
  }

  function markFailed(path: string) {
    setFailedPaths((currentPaths) => ({ ...currentPaths, [path]: true }))
  }

  function retryCurrent() {
    if (!current) return
    const path = current.storage_path
    setFailedPaths((currentPaths) => {
      if (!(path in currentPaths)) return currentPaths
      const next = { ...currentPaths }
      delete next[path]
      return next
    })
    setAttempts((currentAttempts) => ({
      ...currentAttempts,
      [path]: (currentAttempts[path] ?? 0) + 1,
    }))
  }

  if (!current) {
    return (
      <section
        id="slides"
        className="ppg-slide-gallery"
        aria-labelledby="ppg-slide-gallery-title"
        data-ppg-slide-gallery={moduleKey}
        data-ppg-slide-index="0"
        data-ppg-slide-state="empty"
      >
        <header className="ppg-slide-gallery-head">
          <h2 id="ppg-slide-gallery-title" className="ppg-list-title">
            {t('title')}
          </h2>
          <p className="ppg-slide-gallery-intro">{t('intro')}</p>
        </header>
        <p className="ppg-state-line" role="status" data-ppg-slide-empty="true">
          {t('empty')}
        </p>
      </section>
    )
  }

  const baseSrc = slideUrl(current.storage_path)
  const attempt = attempts[current.storage_path] ?? 0
  const imageSrc = baseSrc ? `${baseSrc}${attempt > 0 ? `?retry=${attempt}` : ''}` : ''
  const failed = failedPaths[current.storage_path] === true
  const showError = failed || !imageSrc
  const hintId = `ppg-slide-thumbs-hint-${moduleKey}`

  return (
    <section
      id="slides"
      className="ppg-slide-gallery"
      aria-labelledby="ppg-slide-gallery-title"
      data-ppg-slide-gallery={moduleKey}
      data-ppg-slide-index={safeIndex}
      data-ppg-slide-state={showError ? 'error' : 'ready'}
      onKeyDown={onKeyDown}
    >
      <header className="ppg-slide-gallery-head">
        <h2 id="ppg-slide-gallery-title" className="ppg-list-title">
          {t('title')}
        </h2>
        <p className="ppg-slide-gallery-intro">{t('intro')}</p>
      </header>

      <div className="ppg-slide-gallery-layout">
        <figure
          className="ppg-slide-viewer"
          role="group"
          aria-label={t('viewerLabel')}
          data-ppg-slide-viewer-state={showError ? 'error' : 'ready'}
        >
          {showError
            ? (
              <div className="ppg-slide-error" role="alert">
                <p className="ppg-slide-error-text">{t('loadError')}</p>
                {failed && baseSrc
                  ? (
                    <button
                      type="button"
                      className="ppg-slide-retry"
                      onClick={retryCurrent}
                      data-ppg-slide-retry="true"
                    >
                      {t('retry')}
                    </button>
                  )
                  : null}
              </div>
            )
            : (
              <>
                {/* Pre-optimized WebP from Storage; explicit dimensions reserve the box. */}
                {/* Thumbnails reuse this same cached URL (no separate thumbnail path in the catalog). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={`${current.storage_path}:${attempt}`}
                  className="ppg-slide-image"
                  src={imageSrc}
                  alt={alt}
                  width={SLIDE_WIDTH}
                  height={SLIDE_HEIGHT}
                  loading={safeIndex === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  onError={() => markFailed(current.storage_path)}
                />
              </>
            )}
        </figure>

        <div className="ppg-slide-aside">
          <div className="ppg-slide-controls">
            <button
              type="button"
              className="ppg-slide-step"
              onClick={() => stepBy(-1)}
              disabled={atStart}
            >
              {t('previous')}
            </button>
            <p className="ppg-slide-counter" aria-live="polite">
              {t('slideOf', { n: safeIndex + 1, total })}
            </p>
            <button
              type="button"
              className="ppg-slide-step"
              onClick={() => stepBy(1)}
              disabled={atEnd}
            >
              {t('next')}
            </button>
          </div>

          <p id={hintId} className="ppg-slide-thumbs-hint">{t('scrollHint')}</p>
          <div
            className="ppg-slide-thumbs-wrap"
            role="region"
            aria-label={t('thumbnailsLabel')}
            aria-describedby={hintId}
            tabIndex={0}
            data-ppg-slide-thumbs-region="true"
          >
            <ol className="ppg-slide-thumbs">
              {slides.map((slide, thumbIndex) => {
                const thumbAlt = locale === 'th' ? slide.alt_th : slide.alt_en
                const thumbSrc = slideUrl(slide.storage_path)
                return (
                  <li key={slide.storage_path} className="ppg-slide-thumb-item">
                    <button
                      ref={thumbIndex === safeIndex ? activeThumbRef : undefined}
                      type="button"
                      className="ppg-slide-thumb"
                      onClick={() => goTo(thumbIndex)}
                      aria-current={thumbIndex === safeIndex ? 'true' : undefined}
                      aria-label={t('thumbnailLabel', { n: thumbIndex + 1, alt: thumbAlt })}
                    >
                      {thumbSrc
                        ? (
                          <>
                            {/* Decorative inside the labelled thumbnail button. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={thumbSrc}
                              alt=""
                              width={SLIDE_WIDTH}
                              height={SLIDE_HEIGHT}
                              loading="lazy"
                              decoding="async"
                            />
                          </>
                        )
                        : <span className="ppg-slide-thumb-placeholder" aria-hidden="true" />}
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}
