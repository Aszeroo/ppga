#!/usr/bin/env node
/**
 * Copy-sweep gate for messages/th.json (COPY-01 / Phase 2 TEST-01).
 *
 * Walks every leaf string in the Thai locale and fails on regressions:
 *   - the old login typo (missing vowel / detached tone mark)
 *   - ASCII "..." ellipses (Thai copy uses the single ellipsis character)
 *   - "(Immutable)" / "Immutable" tags
 *   - "Final Project" and other retired learner-facing flow terms
 *   - raw debug strings / backend diagnostics (network error, HTTP 4xx/5xx,
 *     NEXT_PUBLIC_, permission_denied, no session, not-configured,
 *     undefined, [object Object])
 *   - raw i18n key leaks (`namespace.someKey` for any top-level namespace)
 *
 * The UI-level checks (rendered `.detail`, legacy routes, hydration leaks)
 * stay in the Playwright specs; this gate is fast and deterministic for CI's
 * typecheck job.
 *
 * Usage: node scripts/validate-copy.mjs
 * Exit 1 when any finding exists.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const messagesPath = resolve(root, 'messages/th.json')
const messages = JSON.parse(readFileSync(messagesPath, 'utf8'))

/** Flatten the message tree to dotted-key -> string leaves. */
function flatten(obj, prefix = '', out = []) {
  for (const [key, value] of Object.entries(obj)) {
    const dotted = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out.push([dotted, value])
    else if (value && typeof value === 'object') flatten(value, dotted, out)
  }
  return out
}

const leaves = flatten(messages)
const namespaces = Object.keys(messages).sort((a, b) => b.length - a.length)
const namespacePattern = new RegExp(
  `(?:^|[^A-Za-z0-9_])(${namespaces.map((ns) => ns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\.[A-Za-z][A-Za-z0-9]*(?:\\.[A-Za-z][A-Za-z0-9]*)*`,
)

// Thai literals are written as \uXXXX escapes so this file stays ASCII-only.
const LOGIN_TYPO = '\u0e0a\u0e37\u0e48\u0e1c\u0e39\u0e49\u0e43\u0e0a\u0e49' // "chue-phu-chai" typo

const rules = [
  {
    id: 'login-typo',
    test: (value) => value.includes(LOGIN_TYPO),
  },
  {
    id: 'ascii-ellipsis',
    test: (value) => value.includes('...'),
  },
  {
    id: 'immutable-tag',
    test: (value) => /\bImmutable\b/i.test(value),
  },
  {
    id: 'retired-final-project',
    test: (value) => /\bFinal\s+Project\b/i.test(value),
  },
  {
    id: 'retired-flow-term',
    test: (value) =>
      /\b(?:Self[\s-]?Check|Practical\s+Mission|Worksheet)\b/i.test(value),
  },
  {
    id: 'debug-network-error',
    test: (value) => /\bnetwork\s+error\b/i.test(value),
  },
  {
    id: 'debug-http-status',
    test: (value) =>
      /\bHTTP(?:\/\d+(?:\.\d+)?)?[\s:]+[1-5]\d{2}\b/i.test(value) ||
      /\b(?:status|code)\s*[:=]?\s*[45]\d{2}\b/i.test(value),
  },
  {
    id: 'debug-env',
    test: (value) => /NEXT_PUBLIC_/i.test(value),
  },
  {
    id: 'debug-permission-denied',
    test: (value) => /permission_denied/i.test(value),
  },
  {
    id: 'debug-no-session',
    test: (value) => /\bno\s+session\b/i.test(value),
  },
  {
    id: 'debug-not-configured',
    test: (value) => /not-configured/i.test(value),
  },
  {
    id: 'debug-undefined',
    test: (value) => /\bundefined\b/i.test(value),
  },
  {
    id: 'debug-object-object',
    test: (value) => value.includes('[object Object]'),
  },
  {
    id: 'raw-i18n-key',
    test: (value) => namespacePattern.test(value),
  },
]

const findings = []
for (const [key, value] of leaves) {
  for (const rule of rules) {
    if (rule.test(value)) findings.push({ key, rule: rule.id, value })
  }
}

for (const finding of findings) {
  console.log(`FAILED ${finding.key} [${finding.rule}]: ${JSON.stringify(finding.value)}`)
}
console.log(`${findings.length} failure(s) over ${leaves.length} leaf values`)
process.exit(findings.length ? 1 : 0)
