import fs from 'node:fs'

/** The app stylesheet in cascade order. Split for maintenance; tests read the
 * concatenated source exactly as the root layout imports it. */
const FILES = [
  'app/globals.css',
  'app/styles/components.css',
  'app/styles/pages.css',
  'app/styles/arcade-v4.css',
  'app/styles/quest-console.css',
]

export function readAppCss(): string {
  return FILES.map((file) => fs.readFileSync(file, 'utf8')).join('\n')
}
