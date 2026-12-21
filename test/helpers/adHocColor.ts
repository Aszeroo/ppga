/**
 * Token-purity scanner for source assertions (components and CSS).
 *
 * Flags every ad-hoc colour form a design-system test cares about: hex
 * (#rgb/#rgba/#rrggbb/#rrggbbaa), rgb()/rgba()/hsl()/hsla()/modern colour
 * functions, and named CSS colours used as values. Token references
 * (`var(--ppg-*)`) and identifiers containing hyphen/word chars are ignored;
 * TS/TSX named colours are only read from string literals so prose in JSX or
 * comments never trips the scan.
 */

const HEX = /(?<![&A-Za-z0-9_])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/gi
const NAMED = /(?:^|[^A-Za-z0-9_-])(?:black|white|red|green|blue|yellow|orange|purple|pink|gray|grey|brown|cyan|magenta|navy|teal|maroon|olive|lime|aqua|fuchsia|silver|gold)(?![A-Za-z0-9_-])/gi
const STRING_LITERAL = /(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g

function stripComments(source: string, kind: 'ts' | 'css'): string {
  const withoutBlock = source.replace(/\/\*[\s\S]*?\*\//g, '')
  if (kind === 'css') return withoutBlock
  return withoutBlock.replace(/(^|[^:\\])\/\/.*$/gm, '$1')
}

function pushMatches(findings: Set<string>, source: string, pattern: RegExp, trim = false) {
  for (const match of source.matchAll(pattern)) {
    findings.add(trim ? match[0].trim() : match[0])
  }
}

export function findAdHocColors(source: string, kind: 'ts' | 'css'): string[] {
  const clean = stripComments(source, kind)
  const findings = new Set<string>()
  pushMatches(findings, clean, HEX)
  pushMatches(findings, clean, COLOR_FUNCTION)
  const withoutVars = clean.replace(/var\([^)]*\)/g, '')
  if (kind === 'css') {
    pushMatches(findings, withoutVars, NAMED, true)
  } else {
    for (const match of withoutVars.matchAll(STRING_LITERAL)) {
      const literal = match[2] ?? ''
      pushMatches(findings, literal, NAMED, true)
    }
  }
  return [...findings]
}
