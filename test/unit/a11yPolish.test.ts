import { test, expect } from 'vitest'
import fs from 'node:fs'

import { readAppCss } from '../helpers/appCss'

const read = (file: string) => fs.readFileSync(file, 'utf8')

interface CssRule {
  selectors: string[]
  declarations: string
  media: string[]
}

function splitSelectors(prelude: string): string[] {
  const parts: string[] = []
  let current = ''
  let depth = 0
  for (const ch of prelude) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}

function normalizeSelector(selector: string): string {
  return selector.trim().replace(/\s+/g, ' ').replace(/\s*>\s*/g, ' > ')
}

/** Small balanced-brace CSS rule parser for the cascade assertion (handles
 * nested @media and skips @keyframes/@font-face bodies). */
function parseCssRules(css: string): CssRule[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  let i = 0
  const skipBlock = () => {
    let depth = 1
    while (i < clean.length && depth > 0) {
      if (clean[i] === '{') depth++
      else if (clean[i] === '}') depth--
      i++
    }
  }
  const parseBlock = (media: string[]) => {
    while (i < clean.length) {
      while (i < clean.length && /\s/.test(clean[i])) i++
      if (i >= clean.length) return
      if (clean[i] === '}') {
        i++
        return
      }
      const start = i
      let paren = 0
      let bracket = 0
      while (i < clean.length) {
        const ch = clean[i]
        if (ch === '(') paren++
        else if (ch === ')') paren = Math.max(0, paren - 1)
        else if (ch === '[') bracket++
        else if (ch === ']') bracket = Math.max(0, bracket - 1)
        else if (paren === 0 && bracket === 0 && (ch === '{' || ch === ';' || ch === '}')) break
        i++
      }
      if (i >= clean.length) return
      const prelude = clean.slice(start, i).trim()
      if (clean[i] === ';' || clean[i] === '}') {
        i++
        continue
      }
      i++ // consume '{'
      if (prelude.startsWith('@media')) {
        parseBlock([...media, prelude])
      } else if (prelude.startsWith('@supports') || prelude.startsWith('@layer')) {
        parseBlock(media)
      } else if (prelude.startsWith('@')) {
        skipBlock()
      } else {
        const blockStart = i
        let depth = 1
        while (i < clean.length && depth > 0) {
          if (clean[i] === '{') depth++
          else if (clean[i] === '}') depth--
          if (depth === 0) break
          i++
        }
        const declarations = clean.slice(blockStart, i)
        i++ // consume '}'
        rules.push({ selectors: splitSelectors(prelude).map(normalizeSelector), declarations, media })
      }
    }
  }
  parseBlock([])
  return rules
}

function cascadeMinHeight(rules: CssRule[], mode: 'print' | 'screen', selector: string): string | undefined {
  const applicable = (media: string[]) =>
    media.every((query) => (mode === 'print'
      ? /\bprint\b/.test(query) && !/\bscreen\b/.test(query)
      : !/\bprint\b/.test(query)))
  let value: string | undefined
  for (const rule of rules) {
    if (!applicable(rule.media)) continue
    if (!rule.selectors.includes(selector)) continue
    for (const match of rule.declarations.matchAll(/(?:^|;)\s*min-height\s*:\s*([^;]+)/g)) {
      value = match[1].trim()
    }
  }
  return value
}

test('gallery CSS: dead viewer focus rule is gone, thumbnail region fades & focus, reduced motion covered', () => {
  const css = readAppCss()
  expect(css).not.toContain('.ppg-slide-viewer:focus-visible')
  expect(css).toContain('.ppg-slide-thumbs-wrap:focus-visible')
  expect(css).toContain('.ppg-slide-thumbs-wrap::-webkit-scrollbar-thumb')
  expect(css).toContain('scrollbar-width: thin')
  expect(css).toContain('.ppg-slide-thumbs-hint')
  expect(css).toContain('.ppg-slide-error')
  expect(css).toContain('.ppg-slide-retry')
  expect(css).toMatch(/\.ppg-slide-step,\s*\.ppg-slide-retry,\s*\.ppg-slide-thumb\s*\{\s*transition: none;/)
})

test('touch targets: nav pills, rubric score tiles, read-all summary and footer links reach 44px', () => {
  const css = readAppCss()
  const block = (selector: string) => {
    const start = css.indexOf(selector)
    expect(start, `missing ${selector}`).toBeGreaterThan(-1)
    return css.slice(start, css.indexOf('}', start) + 1)
  }
  expect(block('.ppg-nav-pill {')).toContain('min-height: 44px')
  expect(block('.ppg-rubric-score {')).toContain('min-height: 44px')
  expect(block('.ppg-rubric-score {')).toContain('min-width: 44px')
  expect(block('.ppg-step-readall summary {')).toContain('min-height: 44px')
  expect(css).toMatch(/\.ppg-lesson-footer \.ppg-link,\s*\.ppg-shell-footer a\s*\{[^}]*min-height: 44px/)
})

test('print styles hide shell chrome, sidebar and controls while keeping lesson and slide content', () => {
  const css = readAppCss()
  const printStart = css.indexOf('@media print')
  expect(printStart).toBeGreaterThan(-1)
  const printBlock = css.slice(printStart)
  for (const hidden of [
    '.ppg-rail',
    '.ppg-topbar',
    '.ppg-nav',
    '.ppg-step-index',
    '.ppg-slide-controls',
    '.ppg-slide-retry',
    '.ppg-slide-thumbs-wrap',
    '.ppg-lesson-nav',
    '.ppg-sc-cta-row',
  ]) {
    expect(printBlock).toContain(hidden)
  }
  expect(printBlock).toContain('display: none !important')
  expect(printBlock).toContain('.ppg-slide-viewer')
  expect(printBlock).toContain('.ppg-lesson-layout')
  expect(printBlock).toMatch(/\.ppg-app-body\s*>\s*#ppg-main\s*\{\s*min-height:\s*0;/)
})

test('CSS cascade: print main min-height override beats the screen reservation, which still applies on screen', () => {
  const rules = parseCssRules(readAppCss())
  const selector = normalizeSelector('.ppg-app-body > #ppg-main')
  expect(cascadeMinHeight(rules, 'print', selector)).toBe('0')
  expect(cascadeMinHeight(rules, 'screen', selector)).toBe('calc(100dvh - 32px)')
})

test('teacher review rubric uses Thai labels/descriptors and meaningful score names', () => {
  const page = read('app/[locale]/teacher/review/[submissionId]/page.tsx')
  expect(page).toContain('criterion.label_th')
  expect(page).toContain('d.descriptor_th')
  expect(page).toContain('aria-labelledby={labelId}')
  expect(page).toContain('aria-label={scoreName}')
  expect(page).not.toMatch(/\{criterion\.label_en\}/)
  expect(page).not.toMatch(/\{d\.descriptor_en\}/)
  expect(page).toContain('label_th || criterion.label_en')
})

test('SlideGallery has no raw hex colours and uses a labelled focusable thumbnail region', () => {
  const src = read('components/SlideGallery.tsx')
  expect(src).not.toMatch(/#[0-9a-fA-F]{6}/)
  expect(src).toContain('role="region"')
  expect(src).toContain('tabIndex={0}')
  expect(src).toContain("t('scrollHint')")
  expect(src).toContain("t('loadError')")
  expect(src).toContain("t('retry')")
  expect(src).toContain("t('empty')")
})

test('operator upload script targets the public bucket with long cacheControl and protects repo content', () => {
  const script = read('scripts/upload-lesson-slides.mjs')
  expect(script).toContain("const BUCKET = 'ppg-lesson-slides'")
  expect(script).toContain("const DEFAULT_CACHE_CONTROL = '31536000'")
  expect(script).toContain('cacheControl: options.cacheControl')
  expect(script).toContain('upsert: options.upsert')
  expect(script).toContain('isInside(repoRootReal, resolved)')
  expect(script).toContain('OWNER_CONTENT_FOLDER')
  expect(script).toContain("--dry-run")
  expect(script).toContain("--thumb-dir")
  expect(script).toContain("--width")
  expect(script).not.toContain('writeFile')
  const checker = read('scripts/check-slide-delivery.mjs')
  expect(checker).toContain("const BUCKET = 'ppg-lesson-slides'")
  expect(checker).toContain('max-age=')
})
