/**
 * @vit-environment jsdom
 */
import { render, cleanup, fireEvent, act } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeAll, beforeEach, test, expect, vi } from 'vitest'

afterEach(() => cleanup())

import thMessages from '../../messages/th.json'

import { SlideGallery } from '../../components/SlideGallery'

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
})

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
  window.sessionStorage.clear()
})

const slides = [1, 2, 3].map((n) => ({
  storage_path: `chapter-01/0${n}.webp`,
  alt_th: `สไลด์ประกอบ หน่วยที่ 1 หน้า ${n}`,
  alt_en: `Unit 1 slide ${n}`,
}))

function renderGallery() {
  return render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <SlideGallery moduleKey="chapter-01" slides={slides} locale="th" />
    </NextIntlClientProvider>,
  )
}

test('renders every slide as a thumbnail and marks the current one', () => {
  const { container } = renderGallery()
  const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')!
  expect(gallery).not.toBeNull()
  expect(gallery.querySelectorAll('.ppg-slide-thumb')).toHaveLength(3)

  const current = gallery.querySelectorAll('.ppg-slide-thumb')[0]
  expect(current.getAttribute('aria-current')).toBe('true')
  expect(gallery.querySelector('.ppg-slide-image')?.getAttribute('alt')).toBe('สไลด์ประกอบ หน่วยที่ 1 หน้า 1')
  expect(gallery.querySelector('.ppg-slide-counter')?.textContent).toBe('หน้า 1 / 3')
  expect(gallery.querySelector('.ppg-slide-counter')?.getAttribute('aria-live')).toBe('polite')

  const steps = gallery.querySelectorAll('.ppg-slide-step')
  expect((steps[0] as HTMLButtonElement).disabled).toBe(true)
  expect((steps[1] as HTMLButtonElement).disabled).toBe(false)
})

test('thumbnail click and ArrowRight move the large slide', () => {
  const { container } = renderGallery()
  const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')! as HTMLElement
  const thumbs = gallery.querySelectorAll('.ppg-slide-thumb')

  fireEvent.click(thumbs[1])
  expect(gallery.getAttribute('data-ppg-slide-index')).toBe('1')
  expect(gallery.querySelector('.ppg-slide-image')?.getAttribute('alt')).toBe('สไลด์ประกอบ หน่วยที่ 1 หน้า 2')
  expect(thumbs[1].getAttribute('aria-current')).toBe('true')
  expect(thumbs[0].getAttribute('aria-current')).toBeNull()

  fireEvent.keyDown(gallery, { key: 'ArrowRight' })
  expect(gallery.getAttribute('data-ppg-slide-index')).toBe('2')
  expect(gallery.querySelector('.ppg-slide-image')?.getAttribute('alt')).toBe('สไลด์ประกอบ หน่วยที่ 1 หน้า 3')

  // Both ends stop (no wrapping): the "next" control is disabled at the end.
  const steps = gallery.querySelectorAll('.ppg-slide-step')
  expect((steps[1] as HTMLButtonElement).disabled).toBe(true)

  fireEvent.keyDown(gallery, { key: 'ArrowRight' })
  expect(gallery.getAttribute('data-ppg-slide-index')).toBe('2')
})

test('rapid next clicks and arrow keys advance from the latest index (functional updates, clamped)', () => {
  const { container } = renderGallery()
  const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')! as HTMLElement
  const next = gallery.querySelectorAll('.ppg-slide-step')[1] as HTMLButtonElement

  act(() => {
    next.click()
    next.click()
  })
  expect(gallery.getAttribute('data-ppg-slide-index')).toBe('2')

  act(() => {
    fireEvent.keyDown(gallery, { key: 'ArrowRight' })
    fireEvent.keyDown(gallery, { key: 'ArrowRight' })
  })
  expect(gallery.getAttribute('data-ppg-slide-index')).toBe('2')

  const prev = gallery.querySelectorAll('.ppg-slide-step')[0] as HTMLButtonElement
  act(() => {
    prev.click()
    prev.click()
  })
  expect(gallery.getAttribute('data-ppg-slide-index')).toBe('0')
})

test('a failed slide image shows an accessible alert and retry forces a reload', () => {
  const { container } = renderGallery()
  const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')!
  const img = gallery.querySelector('.ppg-slide-image') as HTMLImageElement
  expect(img.getAttribute('src')).toContain('chapter-01/01.webp')

  fireEvent.error(img)
  expect(gallery.querySelector('.ppg-slide-image')).toBeNull()
  expect(gallery.querySelector('[data-ppg-slide-viewer-state="error"]')).not.toBeNull()
  const alert = gallery.querySelector('.ppg-slide-error') as HTMLElement
  expect(alert.getAttribute('role')).toBe('alert')
  expect(alert.textContent).toContain(thMessages.slides.loadError)

  const retry = gallery.querySelector('[data-ppg-slide-retry="true"]') as HTMLButtonElement
  expect(retry.textContent).toBe(thMessages.slides.retry)
  fireEvent.click(retry)

  const reloaded = gallery.querySelector('.ppg-slide-image') as HTMLImageElement
  expect(reloaded).not.toBeNull()
  expect(reloaded.getAttribute('src')).toBe(
    'https://example.supabase.co/storage/v1/object/public/ppg-lesson-slides/chapter-01/01.webp?retry=1',
  )
  expect(gallery.querySelector('.ppg-slide-error')).toBeNull()
  expect(gallery.querySelector('[data-ppg-slide-viewer-state="ready"]')).not.toBeNull()
})

test('restores the saved slide after mount and saves later changes', () => {
  window.sessionStorage.setItem('ppg:slides:chapter-01', '2')
  const { container } = renderGallery()
  const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')!
  expect(gallery.getAttribute('data-ppg-slide-index')).toBe('2')
  expect(gallery.querySelector('.ppg-slide-image')?.getAttribute('alt')).toBe(slides[2].alt_th)

  fireEvent.click(gallery.querySelectorAll('.ppg-slide-thumb')[0])
  expect(window.sessionStorage.getItem('ppg:slides:chapter-01')).toBe('0')
})

test('empty slides render an empty status and no image or controls', () => {
  const { container } = render(
    <NextIntlClientProvider locale="th" messages={thMessages}>
      <SlideGallery moduleKey="chapter-empty" slides={[]} locale="th" />
    </NextIntlClientProvider>,
  )
  const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-empty"]')!
  expect(gallery.getAttribute('data-ppg-slide-state')).toBe('empty')
  const status = gallery.querySelector('[data-ppg-slide-empty="true"]')
  expect(status?.getAttribute('role')).toBe('status')
  expect(status?.textContent).toBe(thMessages.slides.empty)
  expect(gallery.querySelector('img')).toBeNull()
  expect(gallery.querySelector('.ppg-slide-step')).toBeNull()
  expect(gallery.querySelector('.ppg-slide-thumb')).toBeNull()
})

test('missing Storage base URL renders the error with no empty src request', () => {
  delete process.env.NEXT_PUBLIC_SUP_URL
  try {
    const { container } = renderGallery()
    const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')!
    expect(gallery.querySelectorAll('img[src=""]')).toHaveLength(0)
    expect(gallery.querySelector('.ppg-slide-image')).toBeNull()
    expect(gallery.querySelector('.ppg-slide-error')?.getAttribute('role')).toBe('alert')
    expect(gallery.textContent).toContain(thMessages.slides.loadError)
    for (const img of Array.from(gallery.querySelectorAll('img'))) {
      expect(img.getAttribute('src')).toBeTruthy()
    }
    expect(gallery.querySelectorAll('.ppg-slide-thumb-placeholder')).toHaveLength(3)
    expect(gallery.querySelector('[data-ppg-slide-retry="true"]')).toBeNull()
    expect(gallery.querySelector('[data-ppg-slide-thumbs-region="true"]')).not.toBeNull()
  } finally {
    process.env.NEXT_PUBLIC_SUP_URL = 'https://example.supabase.co'
  }
})

test('thumbnail strip is a labelled keyboard-scrollable region with a hint', () => {
  const { container } = renderGallery()
  const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')!
  const region = gallery.querySelector('[data-ppg-slide-thumbs-region="true"]') as HTMLElement
  expect(region.getAttribute('role')).toBe('region')
  expect(region.getAttribute('aria-label')).toBe(thMessages.slides.thumbnailsLabel)
  expect(region.getAttribute('tabindex')).toBe('0')
  const hintId = region.getAttribute('aria-describedby')
  expect(hintId).toBeTruthy()
  const hint = gallery.querySelector(`#${hintId}`)
  expect(hint?.textContent).toBe(thMessages.slides.scrollHint)
  expect(gallery.querySelectorAll('.ppg-slide-thumb').length).toBe(3)
})

test('active thumbnail scrolls into view on interaction, never on initial mount', () => {
  const spy = vi.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = spy
  try {
    const { container } = renderGallery()
    expect(spy).not.toHaveBeenCalled()
    const gallery = container.querySelector('[data-ppg-slide-gallery="chapter-01"]')! as HTMLElement
    fireEvent.keyDown(gallery, { key: 'ArrowRight' })
    expect(spy).toHaveBeenCalled()
    const activeThumb = gallery.querySelectorAll('.ppg-slide-thumb')[1] as HTMLElement
    expect(spy.mock.contexts[spy.mock.contexts.length - 1]).toBe(activeThumb)
    expect(spy).toHaveBeenLastCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
  } finally {
    if (original) HTMLElement.prototype.scrollIntoView = original
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView
  }
})
