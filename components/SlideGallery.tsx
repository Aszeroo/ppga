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
 *   identical to the server HTML). The save effect is guarded by the key it
 *   hydrated, so a prop change can never write the old position under the
 *   new key.
 * - A failed image (including one that errored before hydration completed)
 *   or a missing Storage base URL shows an accessible alert. When the base
 *   URL exists a retry button appends a cache-busting query so the browser
 *   (and the thumbnail remount) retries; a missing base URL shows a
 *   configuration message with no dead retry control. No `<img>` is rendered
 *   with an empty `src`.
 *
 * Keyboard: ArrowLeft / ArrowRight move the gallery while focus is anywhere
 * inside it. The thumbnail strip is a labelled, focusable scroll region and
 * the active thumbnail scrolls horizontally into view inside that wrapper
 * only after a real reader interaction (never on the initial paint or a
 * restored slide). Both ends are disabled (never wrapping) so the control
 * state matches what a screen reader is told. The current thumbnail is
 * marked with `aria-current`, and the visible slide counter is a polite live
 * region.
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
  const [hydratedKey, setHydratedKey] = useState<string | null>(null)
  const [failedPaths, setFailedPaths] = useState<Record<string, true>>({})
  const [failedThumbPaths, setFailedThumbPaths] = useState<Record<string, true>>({})
  const [attempts, setAttempts] = useState<Record<string, number>>({})
  const activeThumbRef = useRef<HTMLButtonElement>(null)
  const thumbsWrapRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<HTMLElement>(null)
  const viewerImgRef = useRef<HTMLImageElement>(null)
  const interactedKeyRef = useRef<string | null>(null)
  const pendingViewerFocusRef = useRef(false)
  const storageKey = slideStorageKey(moduleKey)
  const total = slides.length
  const safeIndex = clampSlideIndex(index, total)
  const current = total > 0 ? slides[safeIndex] : undefined
  const currentPath = current?.storage_path ?? ''
  const baseSrc = currentPath ? slideUrl(currentPath) : ''
  const attempt = attempts[currentPath] ?? 0
  const imageSrc = baseSrc ? `${baseSrc}${attempt > 0 ? `?retry=${attempt}` : ''}` : ''
  const hasStorageBase = Boolean(process.env.NEXT_PUBLIC_SUP_URL)
  const failed = currentPath ? failedPaths[currentPath] === true : false
  const showError = failed || !imageSrc
  const alt = current ? (locale === 'th' ? current.alt_th : current.alt_en) : ''
  const atStart = safeIndex === 0
  const atEnd = safeIndex === total - 1

  // Restore the reader's slide after mount (never during SSR/hydration, so
  // the first client render matches the server HTML). sessionStorage is
  // per-tab: refresh and back/forward keep the position; a fresh tab starts
  // at slide 1. The hydratedKey records which storageKey this position
  // belongs to so a reused instance never writes the old position under a
  // new key.
  useEffect(() => {
    const restored = readStoredIndex(sessionStorageOrNull(), storageKey, total)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount restore keeps hydration deterministic
    setIndex(restored ?? 0)
    setHydratedKey(storageKey)
  }, [storageKey, total])

  useEffect(() => {
    if (hydratedKey !== storageKey || total <= 0) return
    writeStoredIndex(sessionStorageOrNull(), storageKey, safeIndex)
  }, [hydratedKey, safeIndex, storageKey, total])

  // Detect image failures that happened before React attached onError: a
  // browser can finish a broken request before hydration, leaving
  // complete=true with naturalWidth=0 and no error event to observe.
  useEffect(() => {
    if (!currentPath || showError) return
    const img = viewerImgRef.current
    if (!img) return
    if (img.complete && img.naturalWidth === 0) {
      setFailedPaths((currentPaths) => ({ ...currentPaths, [currentPath]: true }))
    }
  }, [currentPath, imageSrc, showError])

  // Keep the active thumbnail inside its own horizontal scroller after a
  // real reader interaction (next/prev, keyboard, thumbnail click). Restoring
  // a saved slide after mount never scrolls anything: the page never jumps
  // and the wrapper stays put until the reader steps through the gallery.
  useEffect(() => {
    if (hydratedKey !== storageKey || interactedKeyRef.current !== storageKey) return
    const active = activeThumbRef.current
    const wrap = thumbsWrapRef.current
    if (!active || !wrap) return
    // Measure both rects in viewport coordinates: `offsetLeft` is relative to
    // the nearest positioned ancestor (the body here, because the wrapper
    // and its ancestors are not positioned), so it includes the rail margin
    // and page padding. Rect math plus the current scroll offset yields the
    // thumbnail's position inside the scroll content only.
    const activeRect = active.getBoundingClientRect()
    const wrapRect = wrap.getBoundingClientRect()
    const activeContentLeft = activeRect.left - wrapRect.left + wrap.scrollLeft
    const targetLeft = activeContentLeft - (wrap.clientWidth - activeRect.width) / 2
    const maxScrollLeft = Math.max(0, wrap.scrollWidth - wrap.clientWidth)
    wrap.scrollLeft = Math.min(Math.max(0, targetLeft), maxScrollLeft)
  }, [hydratedKey, safeIndex, storageKey])

  // Retrying unmounts the focused retry button; once the viewer remounts,
  // move focus to the labelled viewer group (a programmatic, non-tabbable
  // target) so keyboard and screen-reader readers are not dropped to body.
  useEffect(() => {
    if (!pendingViewerFocusRef.current) return
    pendingViewerFocusRef.current = false
    if (showError || !currentPath) return
    viewerRef.current?.focus()
  }, [showError, currentPath])

  function commitIndex(update: (currentIndex: number) => number) {
    setIndex((currentIndex) => clampSlideIndex(update(clampSlideIndex(currentIndex, total)), total))
  }

  function goTo(next: number) {
    interactedKeyRef.current = storageKey
    commitIndex(() => next)
  }

  function stepBy(delta: number) {
    interactedKeyRef.current = storageKey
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
    setFailedPaths((currentPaths) => (currentPaths[path] ? currentPaths : { ...currentPaths, [path]: true }))
  }

  function markThumbFailed(path: string) {
    setFailedThumbPaths((currentPaths) => (currentPaths[path] ? currentPaths : { ...currentPaths, [path]: true }))
  }

  function retryCurrent() {
    if (!current) return
    const path = current.storage_path
    pendingViewerFocusRef.current = true
    setFailedPaths((currentPaths) => {
      if (!(path in currentPaths)) return currentPaths
      const next = { ...currentPaths }
      delete next[path]
      return next
    })
    setFailedThumbPaths((currentPaths) => {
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
          ref={viewerRef}
          className="ppg-slide-viewer"
          role="group"
          aria-label={t('viewerLabel')}
          tabIndex={-1}
          data-ppg-slide-viewer-state={showError ? 'error' : 'ready'}
        >
          {showError
            ? (
              <div
                className="ppg-slide-error"
                role="alert"
                data-ppg-slide-error={!hasStorageBase ? 'config' : 'load'}
              >
                <p className="ppg-slide-error-text">
                  {!hasStorageBase ? t('configError') : t('loadError')}
                </p>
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
                  ref={viewerImgRef}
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
            ref={thumbsWrapRef}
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
                const thumbBase = slideUrl(slide.storage_path)
                const thumbAttempt = attempts[slide.storage_path] ?? 0
                const thumbSrc = thumbBase
                  ? `${thumbBase}${thumbAttempt > 0 ? `?retry=${thumbAttempt}` : ''}`
                  : ''
                const thumbFailed = failedThumbPaths[slide.storage_path] === true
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
                      {thumbSrc && !thumbFailed
                        ? (
                          <>
                            {/* Decorative inside the labelled thumbnail button. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              key={`${slide.storage_path}:${thumbAttempt}`}
                              src={thumbSrc}
                              alt=""
                              width={SLIDE_WIDTH}
                              height={SLIDE_HEIGHT}
                              loading="lazy"
                              decoding="async"
                              onError={() => markThumbFailed(slide.storage_path)}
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
