#!/usr/bin/env node
/**
 * Fails deploy builds when the public site origin is missing or a placeholder,
 * so sitemap/canonical/Open Graph URLs can never ship as reklama55.example.
 */
const raw = process.env.VITE_SITE_URL?.trim()

if (!raw) {
  console.error(
    '[site-url] VITE_SITE_URL is required for deploy builds (set repository variable SITE_URL / export VITE_SITE_URL).',
  )
  process.exit(1)
}

let url
try {
  url = new URL(raw)
} catch {
  console.error(`[site-url] VITE_SITE_URL is not a valid URL: ${raw}`)
  process.exit(1)
}

const hostname = url.hostname.toLowerCase()
const reservedHost =
  hostname === 'localhost' ||
  hostname.endsWith('.localhost') ||
  hostname.endsWith('.example') ||
  hostname === 'example.com' ||
  hostname.endsWith('.example.com')

if (
  url.protocol !== 'https:' ||
  reservedHost ||
  url.username ||
  url.password ||
  url.port ||
  url.pathname !== '/' ||
  url.search ||
  url.hash
) {
  console.error(
    '[site-url] VITE_SITE_URL must be a public HTTPS origin with no path, query, credentials, or placeholder host.',
  )
  process.exit(1)
}

console.log(`[site-url] deploy origin: ${url.origin}`)
