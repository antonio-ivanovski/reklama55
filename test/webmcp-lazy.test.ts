import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const localeLayout = readFileSync(join(root, 'src/routes/$locale.tsx'), 'utf8')

describe('lazy WebMCP mounting', () => {
  test('keeps the global tool bundle behind a capability-gated dynamic import', () => {
    expect(localeLayout).not.toMatch(/import\s+\{[^}]*GlobalAgentTools[^}]*\}\s+from/)
    expect(localeLayout).toContain("import('#/features/agent/GlobalAgentTools')")
    expect(localeLayout).toContain('isWebMcpSupported')
    expect(localeLayout).toContain('useSyncExternalStore')
    expect(localeLayout).toContain('getServerWebMcpSupportSnapshot')
    expect(localeLayout).toContain('<Suspense fallback={null}>')
  })
})
