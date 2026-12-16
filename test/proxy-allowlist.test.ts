import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

describe('upstream proxy container security', () => {
  test('allowlist, no-redirect and body bounds tests pass', async () => {
    const proc = Bun.spawn(
      [
        'python3',
        '-B',
        '-m',
        'unittest',
        'discover',
        '-s',
        'containers/upstream-proxy',
        '-p',
        'test_*.py',
      ],
      {
        cwd: root,
        stdout: 'pipe',
        stderr: 'pipe',
      },
    )
    const [exitCode, stdout, stderr] = await Promise.all([
      proc.exited,
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    if (exitCode !== 0) {
      throw new Error(`python proxy tests failed:\n${stdout}\n${stderr}`)
    }
    expect(exitCode).toBe(0)
    expect(stderr).toContain('OK')
  })
})
