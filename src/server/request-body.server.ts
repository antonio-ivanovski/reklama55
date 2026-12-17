function hasInvalidOrOversizedDeclaredLength(
  request: Request | Response,
  maxBytes: number,
): boolean {
  const declaredHeader = request.headers.get('content-length')
  if (declaredHeader === null) return false
  const declaredText = declaredHeader.trim()
  if (!/^\d+$/.test(declaredText)) return true
  const declared = Number(declaredText)
  return !Number.isSafeInteger(declared) || declared > maxBytes
}

async function readBoundedChunks(
  request: Request | Response,
  maxBytes: number,
): Promise<Uint8Array[] | null> {
  if (hasInvalidOrOversizedDeclaredLength(request, maxBytes)) return null
  if (!request.body) return []

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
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
      chunks.push(value)
    }
    return chunks
  } finally {
    reader.releaseLock()
  }
}

export async function readBoundedText(
  request: Request | Response,
  maxBytes: number,
): Promise<string | null> {
  const chunks = await readBoundedChunks(request, maxBytes)
  if (chunks === null) return null
  const decoder = new TextDecoder('utf-8')
  const parts: string[] = []
  for (const chunk of chunks) parts.push(decoder.decode(chunk, { stream: true }))
  parts.push(decoder.decode())
  return parts.join('')
}

export async function readBoundedBytes(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const chunks = await readBoundedChunks(request, maxBytes)
  if (chunks === null) return null
  let total = 0
  for (const chunk of chunks) total += chunk.byteLength
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}
