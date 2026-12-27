#!/usr/bin/env node
/**
 * Post-deploy smoke check for reklama55.
 *
 * Usage:
 *   SITE_URL=https://reklama55.example bun scripts/smoke-deploy.mjs
 *   bun scripts/smoke-deploy.mjs --url http://127.0.0.1:8787   (loopback testing)
 *
 * Tuning (bounded):
 *   SMOKE_ATTEMPTS   default 12 (1-60)
 *   SMOKE_DELAY_MS   default 5000 (0-60000)
 *   SMOKE_TIMEOUT_MS default 10000 (500-60000)
 *
 * Retries handle Worker/container cold starts and deploy propagation. Only
 * endpoint names, HTTP status/diagnostics are logged; response bodies are not
 * printed.
 */
import { resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
const RESERVED_HOST_SUFFIXES = ['.example', '.example.com', '.localhost']

const USAGE = `Usage: SITE_URL=https://... bun scripts/smoke-deploy.mjs
       bun scripts/smoke-deploy.mjs --url http://127.0.0.1:<port>
Environment: SMOKE_ATTEMPTS=12 SMOKE_DELAY_MS=5000 SMOKE_TIMEOUT_MS=10000`

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateSiteUrl(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) throw new Error('SITE_URL is required (or pass --url)')
  let url
  try {
    url = new URL(trimmed)
  } catch {
    throw new Error('SITE_URL is not a valid URL')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('SITE_URL must use http or https')
  }
  if (url.username || url.password) {
    throw new Error('SITE_URL must not include credentials')
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SITE_URL must be an origin with no path, query, or hash')
  }
  const host = url.hostname.toLowerCase()
  const loopback = LOOPBACK_HOSTS.has(host)
  if (url.protocol !== 'https:' && !loopback) {
    throw new Error('SITE_URL must use https outside loopback testing')
  }
  if (
    !loopback &&
    (host === 'example.com' || RESERVED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix)))
  ) {
    throw new Error('SITE_URL must not use a placeholder host')
  }
  return url.origin
}

export function readEnvInt(name, fallback, min, max) {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`)
  }
  return value
}

function parseArgs(argv) {
  let cliUrl = null
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--url') {
      const value = argv[index + 1]
      if (!value) throw new Error('--url requires a value')
      cliUrl = value
      index += 1
    } else if (arg.startsWith('--url=')) {
      cliUrl = arg.slice('--url='.length)
    } else if (arg === '--help' || arg === '-h') {
      return { help: true, url: null }
    } else {
      throw new Error(`unknown argument: ${arg}`)
    }
  }
  return { help: false, url: cliUrl }
}

function expectStatus(response, expected) {
  if (response.status !== expected) {
    throw new Error(`HTTP ${response.status} (expected ${expected})`)
  }
}

function expectContentType(response, expectedPart) {
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (!contentType.includes(expectedPart)) {
    throw new Error(`unexpected content-type: ${contentType || '(missing)'}`)
  }
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`timeout after ${timeoutMs}ms`, { cause: error })
    }
    const message = error instanceof Error ? error.message : 'network error'
    throw new Error(message.slice(0, 120) || 'network error', { cause: error })
  } finally {
    clearTimeout(timer)
  }
}

export const SMOKE_CHECKS = [
  {
    name: 'GET /api/v1/meta',
    async run(baseUrl, timeoutMs) {
      const response = await fetchWithTimeout(
        `${baseUrl}/api/v1/meta`,
        { method: 'GET', headers: { Accept: 'application/json' } },
        timeoutMs,
      )
      expectStatus(response, 200)
      expectContentType(response, 'application/json')
      const data = await response.json()
      if (
        !isRecord(data) ||
        data.name !== 'reklama55' ||
        data.mcp !== '/mcp' ||
        !Array.isArray(data.mcpTools) ||
        data.mcpTools.length === 0
      ) {
        throw new Error('unexpected metadata payload')
      }
    },
  },
  {
    name: 'POST /mcp ping',
    async run(baseUrl, timeoutMs) {
      const response = await fetchWithTimeout(
        `${baseUrl}/mcp`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 'smoke', method: 'ping' }),
        },
        timeoutMs,
      )
      expectStatus(response, 200)
      expectContentType(response, 'application/json')
      const data = await response.json()
      if (!isRecord(data) || data.jsonrpc !== '2.0' || 'error' in data || !isRecord(data.result)) {
        throw new Error('unexpected JSON-RPC ping response')
      }
    },
  },
  {
    name: 'GET /llms.txt',
    async run(baseUrl, timeoutMs) {
      const response = await fetchWithTimeout(
        `${baseUrl}/llms.txt`,
        { method: 'GET', headers: { Accept: 'text/plain' } },
        timeoutMs,
      )
      expectStatus(response, 200)
      expectContentType(response, 'text/plain')
      const text = await response.text()
      if (!text.includes('reklama55') || !text.includes('/api/v1/meta')) {
        throw new Error('unexpected llms.txt body')
      }
    },
  },
  {
    name: 'GET /sitemap.xml',
    async run(baseUrl, timeoutMs) {
      const response = await fetchWithTimeout(
        `${baseUrl}/sitemap.xml`,
        { method: 'GET', headers: { Accept: 'application/xml,text/xml' } },
        timeoutMs,
      )
      expectStatus(response, 200)
      expectContentType(response, 'xml')
      const text = await response.text()
      const isUrlset = text.includes('<urlset') && text.includes('</urlset>')
      const isSitemapIndex =
        text.includes('<sitemapindex') &&
        text.includes('</sitemapindex>') &&
        text.includes('/sitemap-pages.xml</loc>')
      if (!isUrlset && !isSitemapIndex) {
        throw new Error('unexpected sitemap.xml body')
      }
    },
  },
]

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function describeFailure(error) {
  const message = error instanceof Error ? error.message : 'failed'
  return message.slice(0, 160) || 'failed'
}

function runCheckWithTimeout(check, baseUrl, timeoutMs) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs)
  })
  return Promise.race([check.run(baseUrl, timeoutMs), timeout]).finally(() => clearTimeout(timer))
}

export async function runSmoke({
  baseUrl,
  attempts,
  delayMs,
  timeoutMs,
  fetchChecks = SMOKE_CHECKS,
  wait = sleep,
  logger = console,
}) {
  let lastFailures = []
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- bounded retry attempt waits for its parallel checks before deciding whether to retry
    const results = await Promise.all(
      fetchChecks.map(async (check) => {
        try {
          await runCheckWithTimeout(check, baseUrl, timeoutMs)
          return { name: check.name, error: null }
        } catch (error) {
          return { name: check.name, error: describeFailure(error) }
        }
      }),
    )
    const failures = results.filter((result) => result.error !== null)
    if (failures.length === 0) {
      logger.log(
        `[smoke] all ${fetchChecks.length} checks passed for ${baseUrl} (attempt ${attempt}/${attempts})`,
      )
      return true
    }
    lastFailures = failures
    if (attempt < attempts) {
      const summary = failures.map((failure) => `${failure.name} (${failure.error})`).join('; ')
      logger.error(`[smoke] attempt ${attempt}/${attempts} failed: ${summary}`)
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded delay between retry attempts
      await wait(delayMs)
    }
  }

  const summary = lastFailures.map((failure) => `${failure.name} (${failure.error})`).join('; ')
  logger.error(`[smoke] failed after ${attempts} attempt(s) for ${baseUrl}: ${summary}`)
  return false
}

async function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`[smoke] ${error instanceof Error ? error.message : 'invalid arguments'}`)
    process.exit(1)
  }
  if (args.help) {
    console.log(USAGE)
    return
  }

  let baseUrl
  let attempts
  let delayMs
  let timeoutMs
  try {
    baseUrl = validateSiteUrl(args.url ?? process.env.SITE_URL)
    attempts = readEnvInt('SMOKE_ATTEMPTS', 12, 1, 60)
    delayMs = readEnvInt('SMOKE_DELAY_MS', 5000, 0, 60000)
    timeoutMs = readEnvInt('SMOKE_TIMEOUT_MS', 10000, 500, 60000)
  } catch (error) {
    console.error(`[smoke] ${error instanceof Error ? error.message : 'invalid configuration'}`)
    process.exit(1)
  }

  const ok = await runSmoke({ baseUrl, attempts, delayMs, timeoutMs })
  if (!ok) process.exit(1)
}

const isDirectRun = (() => {
  const arg = process.argv[1]
  if (!arg) return false
  try {
    return resolvePath(arg) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()

if (isDirectRun) {
  main().catch((error) => {
    console.error(`[smoke] ${error instanceof Error ? error.message : 'smoke check failed'}`)
    process.exit(1)
  })
}
