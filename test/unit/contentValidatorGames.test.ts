import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'

test(
  'content validator Learning Arcade game checks pass synthetic self-tests',
  { timeout: 60_000 },
  () => {
    let status = 0
    let output = ''
    try {
      output = execFileSync(
        'python3',
        ['-B', 'scripts/validate-content.py', '--self-test'],
        {
          cwd: process.cwd(),
          encoding: 'utf8',
          timeout: 30_000,
          maxBuffer: 10 * 1024 * 1024,
          stdio: 'pipe',
        },
      )
    } catch (error) {
      const failure = error as {
        status?: number | null
        signal?: string | null
        code?: string
        stdout?: string | Buffer
        stderr?: string | Buffer
      }
      status = typeof failure.status === 'number' ? failure.status : 1
      const detail = [failure.stdout, failure.stderr]
        .map((chunk) => (chunk === undefined ? '' : String(chunk)))
        .filter((chunk) => chunk.length > 0)
        .join('\n')
      output = failure.signal
        ? `self-test terminated (signal=${failure.signal})\n${detail}`
        : detail || String(failure.code ?? '')
    }
    expect(status, output).toBe(0)
    expect(output).toContain('SELF-TEST OK')
  },
)
