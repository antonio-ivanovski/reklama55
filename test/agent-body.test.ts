import { describe, expect, test } from 'bun:test'

import { readBoundedText } from '#/server/agent/request-body.server'

function fakeRequest(
  chunks: Uint8Array[],
  options: {
    contentLength?: string
    onCancel?: () => void
    onPull?: () => void
  } = {},
): Request {
  const queue = [...chunks]
  const headers = new Headers()
  if (options.contentLength !== undefined) headers.set('content-length', options.contentLength)
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        options.onPull?.()
        const chunk = queue.shift()
        if (chunk) controller.enqueue(chunk)
        else controller.close()
      },
      cancel() {
        options.onCancel?.()
      },
    },
    { highWaterMark: 0 },
  )
  return { headers, body } as unknown as Request
}

describe('readBoundedText', () => {
  test('decodes chunked UTF-8 split inside characters', async () => {
    const text = 'Здраво 👋'
    const bytes = new TextEncoder().encode(text)
    const request = fakeRequest([bytes.slice(0, 1), bytes.slice(1, 14), bytes.slice(14)])
    expect(await readBoundedText(request, bytes.byteLength)).toBe(text)
  })

  test('rejects an oversized content-length before reading', async () => {
    let pulls = 0
    const request = fakeRequest([new Uint8Array([1])], {
      contentLength: '11',
      onPull: () => {
        pulls += 1
      },
    })
    expect(await readBoundedText(request, 10)).toBeNull()
    expect(pulls).toBe(0)
  })

  test('reads no declared length, cancels on chunked overflow', async () => {
    let cancelled = false
    let pulls = 0
    const request = fakeRequest([new Uint8Array(3), new Uint8Array(3), new Uint8Array(3)], {
      onCancel: () => {
        cancelled = true
      },
      onPull: () => {
        pulls += 1
      },
    })
    expect(await readBoundedText(request, 5)).toBeNull()
    expect(cancelled).toBe(true)
    expect(pulls).toBe(2)
  })
})
