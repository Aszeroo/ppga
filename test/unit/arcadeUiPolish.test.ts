import { test, expect } from 'vitest'
import fs from 'node:fs'

import { readAppCss } from '../helpers/appCss'

const read = (file: string) => fs.readFileSync(`${process.cwd()}/${file}`, 'utf8')

interface Rule {
  selectors: string[]
  body: string
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function splitSelectors(prelude: string): string[] {
  return prelude
    .split(',')
    .map((selector) => selector.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
}

function parseRules(css: string): Rule[] {
  const clean = stripComments(css)
  const rules: Rule[] = []
  for (const match of clean.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    rules.push({ selectors: splitSelectors(match[1]), body: match[2] })
  }
  return rules
}

function declarationsOf(rules: Rule[], selector: string): string[] {
  return rules.filter((rule) => rule.selectors.includes(selector)).map((rule) => rule.body)
}

function firstRuleBody(rules: Rule[], selector: string): string {
  const body = declarationsOf(rules, selector)[0]
  expect(body, `missing CSS rule for ${selector}`).toBeTruthy()
  return body
}

function declarationValue(body: string, property: string): string {
  const match = body.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'm'))
  expect(match, `missing ${property}`).toBeTruthy()
  return match![1].trim()
}

function rootTokens(globalsCss: string): Record<string, string> {
  const clean = stripComments(globalsCss)
  const start = clean.indexOf(':root')
  expect(start).toBeGreaterThan(-1)
  const open = clean.indexOf('{', start)
  let depth = 1
  let index = open + 1
  while (index < clean.length && depth > 0) {
    if (clean[index] === '{') depth += 1
    else if (clean[index] === '}') depth -= 1
    index += 1
  }
  const block = clean.slice(open + 1, index - 1)
  const tokens: Record<string, string> = {}
  for (const match of block.matchAll(/(--[A-Za-z0-9-]+)\s*:\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim()
  }
  return tokens
}

function resolveColor(value: string, tokens: Record<string, string>, seen = new Set<string>()): string {
  const trimmed = value.trim()
  const variable = trimmed.match(/^var\((--[A-Za-z0-9-]+)\)$/)
  if (variable) {
    const name = variable[1]
    expect(seen.has(name), `cyclic token ${name}`).toBe(false)
    expect(tokens[name], `missing token ${name}`).toBeTruthy()
    seen.add(name)
    return resolveColor(tokens[name], tokens, seen)
  }
  expect(trimmed, `expected a hex colour, got ${trimmed}`).toMatch(/^#[0-9a-fA-F]{6}$/)
  return trimmed
}

function luminance(hex: string): number {
  const clean = hex.replace('#', '')
  const channels = [0, 2, 4].map((offset) => parseInt(clean.slice(offset, offset + 2), 16) / 255)
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function contrast(left: string, right: string): number {
  const a = luminance(left)
  const b = luminance(right)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function reducedMotionBlock(css: string): string {
  const marker = '@media (prefers-reduced-motion: reduce)'
  const start = css.lastIndexOf(marker)
  expect(start).toBeGreaterThan(-1)
  const open = css.indexOf('{', start)
  let depth = 1
  let index = open + 1
  while (index < css.length && depth > 0) {
    if (css[index] === '{') depth += 1
    else if (css[index] === '}') depth -= 1
    index += 1
  }
  return css.slice(open + 1, index - 1)
}

function reducedRules(css: string): Rule[] {
  return parseRules(reducedMotionBlock(css))
}

test('story order contrast tokens and cabinet theme label clear 4.5:1', () => {
  const globalCss = read('app/globals.css')
  const componentCss = read('app/styles/components.css')
  const tokens = rootTokens(globalCss)
  const rules = parseRules(componentCss)
  const colorOf = (token: string) => resolveColor(`var(${token})`, tokens)

  // Find the base (screen) rules, not forced-colors/print overrides.
  const themeBody = firstRuleBody(rules, '.ppg-cabinet-theme')
  const themeColor = resolveColor(declarationValue(themeBody, 'color'), tokens)
  for (const dark of ['--ppg-ink', '--ppg-night-soft']) {
    expect(contrast(themeColor, colorOf(dark)), `.ppg-cabinet-theme on ${dark}`).toBeGreaterThanOrEqual(4.5)
  }
  // The compact variant inherits the same colour.
  const compactBody = firstRuleBody(rules, '.ppg-cabinet--compact .ppg-cabinet-theme')
  expect(compactBody).not.toMatch(/color\s*:/)

  const slotIndexBody = firstRuleBody(rules, '.ppg-game-story-slot-index')
  const slotIndexBg = resolveColor(declarationValue(slotIndexBody, 'background-color'), tokens)
  const slotIndexFg = resolveColor(declarationValue(slotIndexBody, 'color'), tokens)
  expect(contrast(slotIndexFg, slotIndexBg)).toBeGreaterThanOrEqual(4.5)

  const arrowBody = firstRuleBody(rules, '.ppg-game-story-arrow')
  const arrowColor = resolveColor(declarationValue(arrowBody, 'color'), tokens)
  for (const surface of ['--ppg-bg-surface', '--ppg-blue-200', '--ppg-purple-tint']) {
    expect(contrast(arrowColor, colorOf(surface)), `.ppg-game-story-arrow on ${surface}`).toBeGreaterThanOrEqual(4.5)
  }

  const pinBody = firstRuleBody(rules, '.ppg-game-story-slot-pin')
  const pinColor = resolveColor(declarationValue(pinBody, 'color'), tokens)
  for (const surface of ['--ppg-bg-surface', '--ppg-purple-tint', '--ppg-blue-100']) {
    expect(contrast(pinColor, colorOf(surface)), `.ppg-game-story-slot-pin on ${surface}`).toBeGreaterThanOrEqual(4.5)
  }

  const cardIconBody = firstRuleBody(rules, '.ppg-game-story-card-icon')
  const cardIconBg = resolveColor(declarationValue(cardIconBody, 'background-color'), tokens)
  const cardIconFg = resolveColor(declarationValue(cardIconBody, 'color'), tokens)
  expect(contrast(cardIconFg, cardIconBg)).toBeGreaterThanOrEqual(4.5)
})

test('reduced motion overrides beat the high-specificity hero idle and theme motion selectors', () => {
  const componentCss = read('app/styles/components.css')
  const rules = reducedRules(componentCss)
  const shouldDisableAnimation = [
    '.ppg-game-battle[data-ppg-battle-hero-pose] .ppg-game-battle-hero-img',
    '.ppg-game-battle[data-ppg-battle-fx] .ppg-game-battle-fighter',
    '.ppg-game-battle[data-ppg-battle-fx] .ppg-game-battle-projectile',
    '.ppg-game-battle[data-ppg-battle-fx] .ppg-game-battle-impact',
    ".ppg-game-battle[data-ppg-battle-fx='enemyAttack'] .ppg-game-battle-hero-wrap::after",
    ".ppg-game-battle[data-ppg-battle-final-blow='true'] .ppg-game-battle-fighter--enemy",
    '.ppg-game-theme-fx[data-ppg-game-theme-fx] .ppg-game-theme-motion',
    '.ppg-game-theme-fx[data-ppg-game-theme-fx] .ppg-game-theme-accent',
  ]
  for (const selector of shouldDisableAnimation) {
    const bodies = declarationsOf(rules, selector)
    expect(bodies.length, `reduced-motion selector ${selector}`).toBeGreaterThan(0)
    expect(bodies.some((body) => /animation\s*:\s*none/.test(body)), selector).toBe(true)
  }
  for (const selector of [
    ".ppg-game-battle[data-ppg-battle-fx='enemyAttack'] .ppg-game-battle-hero-wrap::after",
  ]) {
    expect(
      declarationsOf(rules, selector).some((body) => /display\s*:\s*none/.test(body)),
      `${selector} hidden`,
    ).toBe(true)
  }
  // The battle hero idle animation rule still exists outside the reduced query.
  expect(componentCss).toMatch(
    /\.ppg-game-battle\[data-ppg-battle-hero-pose='idle'\] \.ppg-game-battle-hero-img\s*\{[^}]*animation:/,
  )
})

test('story order and hotspot surfaces keep responsive breakpoints for 320-1440 layouts', () => {
  const css = stripComments(read('app/styles/components.css'))
  for (const selector of [
    '.ppg-game-story-cards',
    '.ppg-game-hotspot-grid',
    '.ppg-game-hotspot-ribbon-commands',
    '.ppg-game-hotspot-table-tools',
    '.ppg-game-hotspot-delivery .ppg-game-hotspot-grid',
  ]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    expect(css, `${selector} 560px`).toMatch(
      new RegExp(`@media \\(min-width: 560px\\)\\s*\\{\\s*${escaped}\\s*\\{[^}]*repeat\\(2`),
    )
    expect(css, `${selector} 900px`).toMatch(
      new RegExp(`@media \\(min-width: 900px\\)\\s*\\{\\s*${escaped}\\s*\\{[^}]*repeat\\(3`),
    )
  }
  const appCss = readAppCss()
  expect(appCss).toMatch(/@media \(min-width: 720px\)\s*\{\s*\.ppg-arcade-grid\s*\{[^}]*repeat\(2/)
  expect(appCss).toMatch(/@media \(min-width: 1120px\)\s*\{\s*\.ppg-arcade-grid\s*\{[^}]*repeat\(3/)
  expect(appCss).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.ppg-game-battle[\s\S]*?\.ppg-game-boss-preview/)
})
