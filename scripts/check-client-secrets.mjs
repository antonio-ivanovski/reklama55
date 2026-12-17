#!/usr/bin/env node
/**
 * Fails when the built client bundle (dist/client) contains server-only
 * secrets or internal upstream endpoints documented in docs/security.md.
 *
 * Matches are reported as file + line + pattern name only, never the matched
 * text, so scanned secret values are not echoed into CI logs.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_CLIENT_DIR = join(rootDir, 'dist', 'client')

export const SENSITIVE_PATTERNS = [
  { name: 'UPSTREAM_PROXY_TOKEN', pattern: /\bUPSTREAM_PROXY_TOKEN\b/i },
  { name: 'PROXY_TOKEN', pattern: /\bPROXY_TOKEN\b/i },
  { name: 'SESSION_ENCRYPTION_KEY', pattern: /\bSESSION_ENCRYPTION_KEY\b/i },
  { name: 'OPENCODE_API_KEY', pattern: /\bOPENCODE_API_KEY\b/i },
  { name: 'Exa search', pattern: /\bEXA_API_KEY\b|api\.exa\.ai/i },
  { name: 'REKLAMA5_PROXY', pattern: /\bREKLAMA5_PROXY\b/i },
  { name: 'local-dev-proxy-token', pattern: /local-dev-proxy-token/i },
  { name: 'reklama5.mk/apiWeb', pattern: /reklama5\.mk(?:\\?\/)apiweb/i },
  { name: 'apiUploadFiles', pattern: /apiuploadfiles/i },
  { name: 'proxy.internal', pattern: /proxy\.internal/i },
  { name: 'x-proxy-token', pattern: /x-proxy-token/i },
]

function walkFiles(dir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath))
    } else if (entry.isFile()) {
      files.push(fullPath)
    }
  }
  return files
}

function lineNumberAt(text, index) {
  let line = 1
  for (let position = 0; position < index; position += 1) {
    if (text.charCodeAt(position) === 10) line += 1
  }
  return line
}

export function scanClientBundle(clientDir = DEFAULT_CLIENT_DIR) {
  if (!existsSync(clientDir) || !statSync(clientDir).isDirectory()) {
    throw new Error(`client build directory not found: ${clientDir} (run "bun run build" first)`)
  }

  const findings = []
  const files = walkFiles(clientDir).toSorted()
  for (const fullPath of files) {
    // Latin-1 keeps one byte per code unit so ASCII secret/URL literals are
    // detectable in every asset type (JS, HTML, JSON, SVG, binary) without
    // UTF-8 decoding failures.
    const text = readFileSync(fullPath).toString('latin1')
    const relativePath = relative(clientDir, fullPath).split(sep).join('/')
    for (const { name, pattern } of SENSITIVE_PATTERNS) {
      const regex = new RegExp(
        pattern.source,
        pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
      )
      let match
      while ((match = regex.exec(text)) !== null) {
        findings.push({ file: relativePath, line: lineNumberAt(text, match.index), pattern: name })
        if (match[0].length === 0) regex.lastIndex += 1
      }
    }
  }
  return { filesScanned: files.length, findings }
}

function main() {
  const clientDir = DEFAULT_CLIENT_DIR
  let result
  try {
    result = scanClientBundle(clientDir)
  } catch (error) {
    console.error(
      `[client-secrets] ${error instanceof Error ? error.message : 'client bundle scan failed'}`,
    )
    process.exit(1)
  }

  if (result.findings.length > 0) {
    console.error(
      `[client-secrets] found ${result.findings.length} sensitive pattern match(es) in dist/client:`,
    )
    for (const finding of result.findings) {
      console.error(`  ${finding.file}:${finding.line} [${finding.pattern}]`)
    }
    process.exit(1)
  }

  console.log(
    `[client-secrets] clean: scanned ${result.filesScanned} file(s) in dist/client with ${SENSITIVE_PATTERNS.length} patterns`,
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
