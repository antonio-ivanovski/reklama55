export async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  const declaredHeader = request.headers.get('content-length')
  if (declaredHeader !== null) {
    const declaredText = declaredHeader.trim()
    if (!/^\d+$/.test(declaredText)) return null
    const declared = Number(declaredText)
    if (!Number.isSafeInteger(declared) || declared > maxBytes) return null
  }
  if (!request.body) return ''

  const decoder = new TextDecoder('utf-8')
  const parts: string[] = []
  const reader = request.body.getReader()
  let total = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        try {
          await reader.cancel()
        } catch {
          // Ignore cancellation failures while rejecting an oversized body.
        }
        return null
      }
      parts.push(decoder.decode(value, { stream: true }))
    }
    parts.push(decoder.decode())
    return parts.join('')
  } finally {
    reader.releaseLock()
  }
}
