const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escapes text for safe interpolation into HTML text or quoted attributes. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char)
}

function isControlCode(code: number): boolean {
  return code < 0x20 || code === 0x7f
}

/** Removes control characters and collapses whitespace for single-line text. */
export function singleLine(value: string, maxLength: number): string {
  let sanitized = ''
  for (const char of value) {
    const code = char.charCodeAt(0)
    sanitized += isControlCode(code) ? ' ' : char
  }
  return sanitized.replace(/\s+/g, ' ').trim().slice(0, maxLength)
}

/** Removes unsafe control characters while keeping normal whitespace/newlines. */
export function cleanMultiline(value: string, maxLength: number): string {
  const normalized = value.replaceAll('\r\n', '\n').replaceAll('\r', '\n')
  let sanitized = ''
  for (const char of normalized) {
    const code = char.charCodeAt(0)
    if (code === 0x0a || code === 0x09 || !isControlCode(code)) sanitized += char
  }
  return sanitized.trim().slice(0, maxLength)
}
