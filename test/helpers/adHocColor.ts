/**
 * Token-purity scanner for source assertions (components and CSS).
 *
 * Flags every ad-hoc colour form a design-system test cares about: hex
 * (#rgb/#rgba/#rrggbb/#rrggbbaa), rgb()/rgba()/hsl()/hsla()/modern colour
 * functions (including color-mix/light-dark/device-cmyk/contrast-color), and
 * the full CSS named-colour set used as values (including named colours inside
 * `var()` fallbacks). Token references (`var(--ppg-*)`) and identifiers
 * containing hyphen/word chars are ignored; TS/TSX named colours are only read
 * from string literals so prose in JSX or comments never trips the scan.
 */

const HEX = /(?<![&A-Za-z0-9_])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g
const COLOR_FUNCTION =
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|light-dark|device-cmyk|contrast-color|color)\s*\(/gi
const STRING_LITERAL = /(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g

/** CSS Color Module Level 4 named colours (148). `transparent` and
 * `currentColor` are keywords, not fixed colours, so they stay allowed. */
const NAMED_COLOR_LIST = `
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond
  blue blueviolet brown burlywood cadetblue chartreuse chocolate coral
  cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray
  darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid
  darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
  darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue
  firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod
  gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon
  lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue
  lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue
  mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen
  mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru
  pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown
  salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray
  slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet
  wheat white whitesmoke yellow yellowgreen
`
  .trim()
  .split(/\s+/)
  .sort((a, b) => b.length - a.length)

const NAMED = new RegExp(
  `(?:^|[^A-Za-z0-9_-])(?:${NAMED_COLOR_LIST.join('|')})(?![A-Za-z0-9_-])(?!\\s*\\()`,
  'gi',
)

/**
 * Extract only CSS declaration values (not selectors, property names or
 * at-rule preludes). A tiny quote/paren-aware scanner emits the text after the
 * first top-level `:` of each declaration inside a block (and for bare
 * declaration snippets such as unit-test fixtures). This keeps `.red {}`,
 * `@media (min-width: ...)` and `property:` tokens out of the named-colour
 * scan while preserving values such as `border-color: coral;`.
 */
function extractCssDeclarationValues(source: string): string[] {
  const values: string[] = []

  const processDeclaration = (raw: string) => {
    const text = raw.trim()
    if (!text) return
    let colon = -1
    let parenDepth = 0
    let quote: string | null = null
    let escaped = false
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (quote) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === quote) quote = null
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        continue
      }
      if (ch === '(') parenDepth++
      else if (ch === ')' && parenDepth > 0) parenDepth--
      else if (ch === ':' && parenDepth === 0) {
        colon = i
        break
      }
    }
    if (colon === -1) return
    const property = text.slice(0, colon).trim()
    if (!/^(?:--[A-Za-z0-9_-]+|[A-Za-z-]+)$/.test(property)) return
    values.push(text.slice(colon + 1).trim())
  }

  let segment = ''
  let quote: string | null = null
  let escaped = false
  let braceDepth = 0
  let parenDepth = 0
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      segment += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      segment += ch
      continue
    }
    if (ch === '(') {
      parenDepth++
      segment += ch
      continue
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--
      segment += ch
      continue
    }
    if (parenDepth > 0) {
      segment += ch
      continue
    }
    if (ch === '{') {
      // Selector or at-rule prelude: never a declaration value.
      segment = ''
      braceDepth++
      continue
    }
    if (ch === ';') {
      processDeclaration(segment)
      segment = ''
      continue
    }
    if (ch === '}') {
      if (braceDepth > 0) {
        processDeclaration(segment)
        braceDepth--
      }
      segment = ''
      continue
    }
    segment += ch
  }
  if (segment.trim()) processDeclaration(segment)
  return values
}

/** Mask quoted strings and `url(...)` payloads inside a CSS value: named
 * colours there are content/URL text, not colour tokens. */
function maskCssNonColorText(value: string): string {
  return value
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, ' ')
    .replace(/\burl\s*\([^)]*\)/gi, ' ')
}

function stripComments(source: string, kind: 'ts' | 'css'): string {
  const withoutBlock = source.replace(/\/\*[\s\S]*?\*\//g, '')
  if (kind === 'css') return withoutBlock
  return withoutBlock.replace(/(^|[^:\\])\/\/.*$/gm, '$1')
}

/**
 * Remove `var(--token)` references but keep any fallback expression so a
 * named colour hidden in `var(--ppg-ink, coral)` or a nested fallback is still
 * scanned. Nested `var()` calls are unwrapped recursively.
 */
function unwrapVarFallbacks(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const start = source.indexOf('var(', i)
    if (start === -1) {
      out += source.slice(i)
      break
    }
    out += source.slice(i, start)
    let depth = 0
    let comma = -1
    let end = -1
    for (let j = start + 3; j < source.length; j++) {
      const ch = source[j]
      if (ch === '(') depth++
      else if (ch === ')') {
        depth--
        if (depth === 0) {
          end = j
          break
        }
      } else if (ch === ',' && depth === 1 && comma === -1) {
        comma = j
      }
    }
    if (end === -1) {
      // Malformed/unclosed var(): keep the remainder, no fallback to unwrap.
      out += source.slice(start)
      break
    }
    if (comma !== -1) {
      const fallback = source.slice(comma + 1, end)
      out += ` ${unwrapVarFallbacks(fallback)} `
    } else {
      out += ' '
    }
    i = end + 1
  }
  return out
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
  if (kind === 'css') {
    // Named colours are only meaningful in declaration values; var()
    // fallbacks are unwrapped and quoted/url() text is masked before the
    // scan so selectors, identifiers, functions and content strings never
    // trip it.
    const values = extractCssDeclarationValues(clean)
    const namedSource = values
      .map((value) => maskCssNonColorText(unwrapVarFallbacks(value)))
      .join('\n')
    pushMatches(findings, namedSource, NAMED, true)
  } else {
    const withoutVars = unwrapVarFallbacks(clean)
    for (const match of withoutVars.matchAll(STRING_LITERAL)) {
      const literal = match[2] ?? ''
      pushMatches(findings, literal, NAMED, true)
    }
  }
  return [...findings]
}
