import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'

test('content validator Learning Arcade game checks pass synthetic self-tests', () => {
  const output = execFileSync(
    'python3',
    ['-B', 'scripts/validate-content.py', '--self-test'],
    { cwd: process.cwd(), encoding: 'utf8' },
  )
  expect(output).toContain('SELF-TEST OK')
})
