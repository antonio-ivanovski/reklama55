#!/usr/bin/env node
/**
 * Generates dist/client/sw.js after `vite build` by injecting the shell precache
 * URLs and a content-derived build revision into public/sw.template.js. Runs from
 * the repo root (or any cwd).
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const templatePath = join(rootDir, 'public', 'sw.template.js')
const PRECACHE_PLACEHOLDER = '/* __PRECACHE_ASSETS__ */ []'
const OPTIONAL_PRECACHE_PLACEHOLDER = '/* __PRECACHE_OPTIONAL_ASSETS__ */ []'
const REVISION_PLACEHOLDER = "/* __BUILD_REVISION__ */ 'dev'"
const PLACEHOLDER_TOKENS = [
  '__PRECACHE_ASSETS__',
  '__PRECACHE_OPTIONAL_ASSETS__',
  '__BUILD_REVISION__',
]

function isClientOutDir(dir) {
  if (!existsSync(join(dir, 'assets'))) return false
  // TanStack Start is SSR, so the client output usually has no index.html; manifest/favicon
  // confirm this is the static client directory rather than dist/server/assets.
  return (
    existsSync(join(dir, 'index.html')) ||
    existsSync(join(dir, 'manifest.webmanifest')) ||
    existsSync(join(dir, 'favicon.svg'))
  )
}

function findClientOutDir() {
  const preferred = join(rootDir, 'dist', 'client')
  if (isClientOutDir(preferred)) return preferred

  const distDir = join(rootDir, 'dist')
  if (!existsSync(distDir)) return null

  // Fallback: scan dist (up to depth 2) for the built client directory.
  const queue = [{ dir: distDir, depth: 0 }]
  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) break
    if (isClientOutDir(current.dir)) return current.dir
    if (current.depth >= 2) continue
    for (const entry of readdirSync(current.dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        queue.push({ dir: join(current.dir, entry.name), depth: current.depth + 1 })
      }
    }
  }
  return null
}

function walkFiles(dir, baseDir, extensions) {
  if (!existsSync(dir)) return []
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath, baseDir, extensions))
      continue
    }
    if (!entry.isFile()) continue
    if (entry.name.endsWith('.map') || entry.name === 'sw.js' || entry.name === 'sw.template.js') {
      continue
    }
    if (extensions && !extensions.some((ext) => entry.name.endsWith(ext))) continue
    files.push(relative(baseDir, fullPath).split(sep).join('/'))
  }
  return files
}

function isEntryAsset(file) {
  if (!file.startsWith('assets/')) return false
  const name = file.slice('assets/'.length)
  if (name.includes('/')) return false
  return /^index(?:-[^/]+)?\.js$/.test(name)
}

function compareStrings(left, right) {
  return left.localeCompare(right)
}

function collectPrecacheUrls(clientOut) {
  const assetFiles = walkFiles(join(clientOut, 'assets'), clientOut)
  let entryAssets = assetFiles.filter(isEntryAsset)
  if (entryAssets.length === 0) {
    // Fallback for non-standard Vite entry names: only top-level assets, never lazy chunks.
    entryAssets = assetFiles.filter((file) => /^assets\/[^/]+\.js$/.test(file))
    console.warn('[build-sw] warning: no index-*.js entry asset found; using top-level JS assets')
  }
  const cssAssets = assetFiles.filter((file) => file.endsWith('.css'))
  const critical = new Set([...entryAssets, ...cssAssets])

  if (existsSync(join(clientOut, 'offline.html'))) {
    critical.add('/offline.html')
  } else {
    console.warn('[build-sw] warning: offline.html is missing from dist/client')
  }

  const optional = new Set()
  for (const file of walkFiles(join(clientOut, 'icons'), clientOut, ['.png', '.svg'])) {
    optional.add(`/${file}`)
  }
  for (const file of ['manifest.webmanifest', 'favicon.svg']) {
    if (existsSync(join(clientOut, file))) {
      optional.add(`/${file}`)
    } else {
      console.warn(`[build-sw] warning: ${file} is missing from ${relative(rootDir, clientOut)}`)
    }
  }

  return {
    criticalUrls: [...critical]
      .map((file) => (file.startsWith('/') ? file : `/${file}`))
      .toSorted(compareStrings),
    optionalUrls: [...optional].toSorted(compareStrings),
  }
}

function computeRevision(templateSource, clientOut) {
  const hash = createHash('sha256')
  hash.update('reklama55-sw-revision-v1\n')
  hash.update(templateSource)
  hash.update('\n')
  // Include every emitted/public client file (not just precached paths) so any
  // manifest, offline page, icon, illustration, logo or build chunk content change
  // produces different sw.js bytes and invalidates the previous cache revision.
  for (const file of walkFiles(clientOut, clientOut).toSorted(compareStrings)) {
    hash.update(file)
    hash.update('\0')
    hash.update(readFileSync(join(clientOut, file)))
    hash.update('\0')
  }
  return hash.digest('hex').slice(0, 16)
}

function replacePlaceholder(output, placeholder, replacement, label) {
  if (!output.includes(placeholder)) {
    throw new Error(`[build-sw] placeholder for ${label} not found in public/sw.template.js`)
  }
  return output.replace(placeholder, replacement)
}

function main() {
  const clientOut = findClientOutDir()
  if (!clientOut) {
    console.error(
      '[build-sw] Could not find the built client output (expected dist/client with assets + public files). Run `vite build` first.',
    )
    process.exit(1)
  }

  const template = readFileSync(templatePath, 'utf8')
  const { criticalUrls, optionalUrls } = collectPrecacheUrls(clientOut)
  const revision = computeRevision(template, clientOut)

  let output = template
  output = replacePlaceholder(
    output,
    PRECACHE_PLACEHOLDER,
    JSON.stringify(criticalUrls),
    'precache assets',
  )
  output = replacePlaceholder(
    output,
    OPTIONAL_PRECACHE_PLACEHOLDER,
    JSON.stringify(optionalUrls),
    'optional precache assets',
  )
  output = replacePlaceholder(
    output,
    REVISION_PLACEHOLDER,
    JSON.stringify(revision),
    'build revision',
  )

  if (PLACEHOLDER_TOKENS.some((token) => output.includes(token))) {
    throw new Error('[build-sw] template placeholder was not fully replaced')
  }

  const outputPath = join(clientOut, 'sw.js')
  writeFileSync(outputPath, output)
  // Vite copies public/ verbatim; drop the template so only the generated SW is served.
  rmSync(join(clientOut, 'sw.template.js'), { force: true })

  const assetCount = criticalUrls.filter((url) => url.startsWith('/assets/')).length
  console.log(
    `[build-sw] wrote ${relative(rootDir, outputPath)} — revision ${revision}, ${criticalUrls.length} critical precache URLs (${assetCount} shell assets), ${optionalUrls.length} optional URLs`,
  )
}

const isDirectRun = (() => {
  const arg = process.argv[1]
  if (!arg) return false
  try {
    return resolve(arg) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()

if (isDirectRun) main()
