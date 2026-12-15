#!/usr/bin/env node
/**
 * Generates dist/client/sw.js after `vite build` by injecting the precache URL list
 * into public/sw.template.js. Runs from the repo root (or any cwd).
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const templatePath = join(rootDir, 'public', 'sw.template.js')
const PLACEHOLDER = '/* __PRECACHE_ASSETS__ */ []'
const PLACEHOLDER_TOKEN = '__PRECACHE_ASSETS__'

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
    if (entry.name.endsWith('.map') || entry.name === 'sw.js') continue
    if (extensions && !extensions.some((ext) => entry.name.endsWith(ext))) continue
    files.push(relative(baseDir, fullPath).split(sep).join('/'))
  }
  return files
}

function main() {
  const clientOut = findClientOutDir()
  if (!clientOut) {
    console.error(
      '[build-sw] Could not find the built client output (expected dist/client with assets + public files). Run `vite build` first.',
    )
    process.exit(1)
  }

  const files = [
    ...walkFiles(join(clientOut, 'assets'), clientOut),
    ...walkFiles(join(clientOut, 'icons'), clientOut, ['.png', '.svg']),
  ]

  for (const file of ['manifest.webmanifest', 'favicon.svg', 'offline.html']) {
    if (existsSync(join(clientOut, file))) {
      files.push(file)
    } else {
      console.warn(`[build-sw] warning: ${file} is missing from ${relative(rootDir, clientOut)}`)
    }
  }

  const urls = [...new Set(files.map((file) => `/${file}`))].toSorted()
  const template = readFileSync(templatePath, 'utf8')

  let output
  if (template.includes(PLACEHOLDER)) {
    output = template.replace(PLACEHOLDER, JSON.stringify(urls))
  } else if (template.includes(PLACEHOLDER_TOKEN)) {
    output = template.replace(PLACEHOLDER_TOKEN, JSON.stringify(urls))
  } else {
    throw new Error(
      `[build-sw] placeholders (${PLACEHOLDER} / ${PLACEHOLDER_TOKEN}) not found in public/sw.template.js`,
    )
  }

  if (output.includes(PLACEHOLDER_TOKEN)) {
    throw new Error('[build-sw] precache placeholder was not fully replaced')
  }

  const outputPath = join(clientOut, 'sw.js')
  writeFileSync(outputPath, output)
  // Vite copies public/ verbatim; drop the template so only the generated SW is served.
  rmSync(join(clientOut, 'sw.template.js'), { force: true })

  const assetCount = urls.filter((url) => url.startsWith('/assets/')).length
  console.log(
    `[build-sw] wrote ${relative(rootDir, outputPath)} — ${urls.length} precache URLs (${assetCount} build assets)`,
  )
}

main()
