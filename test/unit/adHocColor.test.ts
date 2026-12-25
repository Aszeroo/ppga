import { test, expect } from 'vitest'

import { findAdHocColors } from '../helpers/adHocColor'

test('flags hex, rgb/hsl and modern colour functions', () => {
  expect(findAdHocColors('color: #fff; background: #112233cc;', 'css')).toEqual(
    expect.arrayContaining(['#fff', '#112233cc']),
  )
  for (const fn of [
    'rgb(1 2 3)',
    'rgba(0, 0, 0, 0.5)',
    'hsl(10 20% 30%)',
    'hsla(10, 20%, 30%, 0.5)',
    'hwb(10 20% 30%)',
    'lab(50% 40 59.5)',
    'lch(50% 40 90)',
    'oklab(0.5 0.1 0.1)',
    'oklch(0.5 0.1 90)',
    'color(display-p3 1 0 0)',
  ]) {
    const name = `${fn.slice(0, fn.indexOf('('))}(`
    expect(findAdHocColors(`color: ${fn};`, 'css'), fn).toEqual([name])
  }
})

test('flags the newer CSS colour functions color-mix, light-dark, device-cmyk and contrast-color', () => {
  for (const fn of [
    'color-mix(in srgb, red 50%, blue)',
    'light-dark(white, black)',
    'device-cmyk(0 1 1 0)',
    'contrast-color(var(--ppg-ink))',
  ]) {
    const findings = findAdHocColors(`color: ${fn};`, 'css')
    expect(findings.length, fn).toBeGreaterThan(0)
  }
  // Specifically the function name itself is caught, not just its arguments.
  expect(findAdHocColors('color: color-mix(in srgb, var(--ppg-ink) 50%, var(--ppg-bg));', 'css')).toEqual([
    'color-mix(',
  ])
  expect(findAdHocColors('color: light-dark(var(--ppg-ink), var(--ppg-bg));', 'css')).toEqual([
    'light-dark(',
  ])
  expect(findAdHocColors('color: device-cmyk(0 1 1 0);', 'css')).toEqual(['device-cmyk('])
  expect(findAdHocColors('color: contrast-color(var(--ppg-ink));', 'css')).toEqual(['contrast-color('])
})

test('covers the full CSS named-colour set beyond the old short list', () => {
  for (const name of [
    'coral',
    'indigo',
    'rebeccapurple',
    'darkslategray',
    'lightgoldenrodyellow',
    'mediumvioletred',
    'papayawhip',
    'tomato',
    'salmon',
    'wheat',
    'chartreuse',
    'cornflowerblue',
    'navajowhite',
    'oldlace',
    'snow',
    'linen',
    'thistle',
  ]) {
    expect(findAdHocColors(`border-color: ${name};`, 'css'), name).toEqual([name])
    expect(findAdHocColors(`border-color: ${name.toUpperCase()};`, 'css'), name).toEqual([
      name.toUpperCase(),
    ])
  }
  // All 148 named colours are known (a representative sweep of the list).
  const names = [
    'aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque',
    'black', 'blanchedalmond', 'blue', 'blueviolet', 'brown', 'burlywood', 'cadetblue',
    'chartreuse', 'chocolate', 'coral', 'cornflowerblue', 'cornsilk', 'crimson', 'cyan',
    'darkblue', 'darkcyan', 'darkgoldenrod', 'darkgray', 'darkgreen', 'darkgrey',
    'darkkhaki', 'darkmagenta', 'darkolivegreen', 'darkorange', 'darkorchid', 'darkred',
    'darksalmon', 'darkseagreen', 'darkslateblue', 'darkslategray', 'darkslategrey',
    'darkturquoise', 'darkviolet', 'deeppink', 'deepskyblue', 'dimgray', 'dimgrey',
    'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen', 'fuchsia', 'gainsboro',
    'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow', 'grey',
    'honeydew', 'hotpink', 'indianred', 'indigo', 'ivory', 'khaki', 'lavender',
    'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue', 'lightcoral', 'lightcyan',
    'lightgoldenrodyellow', 'lightgray', 'lightgreen', 'lightgrey', 'lightpink',
    'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey',
    'lightsteelblue', 'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon',
    'mediumaquamarine', 'mediumblue', 'mediumorchid', 'mediumpurple', 'mediumseagreen',
    'mediumslateblue', 'mediumspringgreen', 'mediumturquoise', 'mediumvioletred',
    'midnightblue', 'mintcream', 'mistyrose', 'moccasin', 'navajowhite', 'navy',
    'oldlace', 'olive', 'olivedrab', 'orange', 'orangered', 'orchid', 'palegoldenrod',
    'palegreen', 'paleturquoise', 'palevioletred', 'papayawhip', 'peachpuff', 'peru',
    'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple', 'red', 'rosybrown',
    'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell', 'sienna',
    'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen',
    'steelblue', 'tan', 'teal', 'thistle', 'tomato', 'turquoise', 'violet', 'wheat',
    'white', 'whitesmoke', 'yellow', 'yellowgreen',
  ]
  expect(new Set(names).size).toBe(148)
  for (const name of names) {
    expect(findAdHocColors(`color: ${name};`, 'css'), name).toEqual([name])
  }
})

test('flags named colours in var() fallbacks, including nested fallbacks', () => {
  expect(findAdHocColors('color: var(--ppg-ink, coral);', 'css')).toEqual(['coral'])
  expect(
    findAdHocColors('background: var(--missing, var(--also-missing, indigo));', 'css'),
  ).toEqual(['indigo'])
  expect(
    findAdHocColors('border-color: var(--ppg-line, color-mix(in srgb, tomato, white));', 'css'),
  ).toEqual(expect.arrayContaining(['color-mix(', 'white', 'tomato']))
  // A plain token reference is never a finding, even if its name contains a colour word.
  expect(findAdHocColors('color: var(--ppg-red-500); background: var(--ppg-ink);', 'css')).toEqual(
    [],
  )
})

test('allows tokens, keywords and non-colour identifiers', () => {
  expect(
    findAdHocColors(
      'color: var(--ppg-fg-heading); background: transparent; border-color: currentColor; outline: none;',
      'css',
    ),
  ).toEqual([])
  expect(
    findAdHocColors(
      'background-image: linear-gradient(180deg, transparent 0 10px, var(--ppg-yellow-tint) 10px);',
      'css',
    ),
  ).toEqual([])
  // Hyphenated identifiers never match a named colour by substring.
  expect(findAdHocColors('.add-red-border { --not-blue: 1; }', 'css')).toEqual([])
})

test('does not flag selectors, functions, urls or content strings as named colours', () => {
  // Selectors / classes named after colours.
  expect(findAdHocColors('.red { color: var(--ppg-ink); }', 'css')).toEqual([])
  expect(findAdHocColors('nav.red:hover, .tan > .white { border-color: var(--ppg-line); }', 'css')).toEqual([])
  // CSS functions whose names collide with named colours.
  expect(findAdHocColors('transform: rotate(tan(45deg));', 'css')).toEqual([])
  expect(findAdHocColors('.x { transform: tan(45deg); }', 'css')).toEqual([])
  // Strings (content) and url() payloads are not colour values.
  expect(findAdHocColors('.x { content: "white"; }', 'css')).toEqual([])
  expect(findAdHocColors(".x { content: 'red'; }", 'css')).toEqual([])
  expect(findAdHocColors('.x { background-image: url(red.png); }', 'css')).toEqual([])
  expect(findAdHocColors('.x { background: url("coral.svg") no-repeat; }', 'css')).toEqual([])
  expect(findAdHocColors('.x { content: var(--ppg-label, "white"); }', 'css')).toEqual([])
  // Real named colours in declaration values and var fallbacks still trip.
  expect(findAdHocColors('.x { border-color: coral; }', 'css')).toEqual(['coral'])
  expect(findAdHocColors('.x { color: var(--ppg-ink, red); }', 'css')).toEqual(['red'])
  expect(
    findAdHocColors('.x { background: var(--ppg-bg, color-mix(in srgb, red 50%, white)); }', 'css'),
  ).toEqual(expect.arrayContaining(['color-mix(', 'red', 'white']))
  expect(findAdHocColors('.x { outline-color: indigo; }', 'css')).toEqual(['indigo'])
})

test('scans TS/TSX string literals only, ignoring comments and non-literals', () => {
  const ts = `
    // coral in a line comment is ignored
    /* indigo in a block comment is ignored */
    const label = 'plain label';
    const style = { color: 'coral' };
    const cssVar = 'var(--ppg-ink, var(--fallback, indigo))';
    const token = 'var(--ppg-red-500)';
    const cls = 'add-red-border';
  `
  expect(findAdHocColors(ts, 'ts')).toEqual(['coral', 'indigo'])
})
