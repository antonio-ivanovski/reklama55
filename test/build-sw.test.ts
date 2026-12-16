import { afterEach, describe, expect, test } from 'bun:test'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const dirs: string[] = []

async function createFixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'reklama55-build-sw-'))
  dirs.push(dir)
  await mkdir(join(dir, 'scripts'), { recursive: true })
  await mkdir(join(dir, 'public'), { recursive: true })
  await mkdir(join(dir, 'dist/client/assets'), { recursive: true })
  await mkdir(join(dir, 'dist/client/icons'), { recursive: true })
  await mkdir(join(dir, 'dist/client/illustrations/categories'), { recursive: true })
  await mkdir(join(dir, 'dist/client/logos/brands'), { recursive: true })

  await cp(join(root, 'scripts/build-sw.mjs'), join(dir, 'scripts/build-sw.mjs'))
  await cp(join(root, 'public/sw.template.js'), join(dir, 'public/sw.template.js'))

  const files: Record<string, string> = {
    'dist/client/assets/index-abc123.js': 'console.log("entry")',
    'dist/client/assets/styles-def456.css': ':root{}',
    'dist/client/assets/lazy-chunk-xyz.js': 'export const lazy = 1',
    'dist/client/assets/font.woff2': 'font-bytes',
    'dist/client/assets/index-abc123.js.map': '{}',
    'dist/client/icons/icon-192.png': 'png',
    'dist/client/manifest.webmanifest': '{"name":"a"}',
    'dist/client/favicon.svg': '<svg/>',
    'dist/client/offline.html': '<html>offline</html>',
    'dist/client/illustrations/categories/car.svg': '<svg/>',
    'dist/client/logos/brands/bmw.svg': '<svg/>',
  }
  await Promise.all(
    Object.entries(files).map(([relativePath, content]) =>
      writeFile(join(dir, relativePath), content),
    ),
  )
  return dir
}

async function runBuildSw(
  dir: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(['bun', join(dir, 'scripts/build-sw.mjs')], {
    cwd: dir,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  return { exitCode, stdout, stderr }
}

function extractArray(source: string, name: string): string[] {
  const match = source.match(new RegExp(`const ${name} = (\\[.*\\])`))
  if (!match?.[1]) throw new Error(`Missing ${name} in generated sw.js`)
  const parsed: unknown = JSON.parse(match[1])
  if (!Array.isArray(parsed) || !parsed.every((item: unknown) => typeof item === 'string')) {
    throw new Error(`${name} in generated sw.js was not a string array`)
  }
  return parsed
}

function extractRevision(source: string): string {
  const match = source.match(/const BUILD_REVISION = "([^"]+)"/)
  if (!match?.[1]) throw new Error('Missing BUILD_REVISION in generated sw.js')
  return match[1]
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('build-sw precache and content revision', () => {
  test('precaches only shell-critical assets and emits a content-derived revision', async () => {
    const dir = await createFixture()
    const result = await runBuildSw(dir)
    expect(result.exitCode).toBe(0)
    const output = await readFile(join(dir, 'dist/client/sw.js'), 'utf8')

    const critical = extractArray(output, 'PRECACHE_ASSETS')
    const optional = extractArray(output, 'PRECACHE_OPTIONAL_ASSETS')
    const revision = extractRevision(output)

    expect(critical).toEqual([
      '/assets/index-abc123.js',
      '/assets/styles-def456.css',
      '/offline.html',
    ])
    expect(optional).toEqual(['/favicon.svg', '/icons/icon-192.png', '/manifest.webmanifest'])
    expect(critical).not.toContain('/assets/lazy-chunk-xyz.js')
    expect(critical).not.toContain('/assets/font.woff2')
    expect(optional).not.toContain('/illustrations/categories/car.svg')
    expect(optional).not.toContain('/logos/brands/bmw.svg')
    expect(revision).toMatch(/^[0-9a-f]{16}$/)
    expect(output).not.toContain('__PRECACHE_ASSETS__')
    expect(output).not.toContain('__PRECACHE_OPTIONAL_ASSETS__')
    expect(output).not.toContain('__BUILD_REVISION__')
    expect(output).toContain(`const BUILD_REVISION = "${revision}"`)
    expect(output).toContain(
      "const PAGES_CACHE = CACHE_PREFIX + 'pages-' + CACHE_VERSION + '-' + BUILD_REVISION",
    )
  })

  test('changes sw.js bytes when a same-path public file content changes', async () => {
    const dir = await createFixture()
    const firstResult = await runBuildSw(dir)
    expect(firstResult.exitCode).toBe(0)
    const firstOutput = await readFile(join(dir, 'dist/client/sw.js'), 'utf8')
    const firstRevision = extractRevision(firstOutput)
    const firstCritical = extractArray(firstOutput, 'PRECACHE_ASSETS')

    await writeFile(join(dir, 'dist/client/manifest.webmanifest'), '{"name":"b"}')
    const secondResult = await runBuildSw(dir)
    expect(secondResult.exitCode).toBe(0)
    const secondOutput = await readFile(join(dir, 'dist/client/sw.js'), 'utf8')
    const secondRevision = extractRevision(secondOutput)
    const secondCritical = extractArray(secondOutput, 'PRECACHE_ASSETS')

    expect(secondOutput).not.toBe(firstOutput)
    expect(secondRevision).not.toBe(firstRevision)
    expect(secondCritical).toEqual(firstCritical)
  })
})
