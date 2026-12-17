import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { AccountClientError } from '#/lib/account-client'
import {
  AD_DRAFT_API_PATH,
  AD_DRAFT_NOTE_MAX,
  AD_DRAFT_PHOTO_MAX_BYTES,
  isMetadataFreeJpeg,
  requestAdDraft,
} from '#/lib/ad-drafting'

function jpegBytes(
  metadata?: 'exif' | 'xmp' | 'icc' | 'comment' | 'thumbnail',
): Uint8Array<ArrayBuffer> {
  const bytes: number[] = [0xff, 0xd8]
  if (metadata === 'thumbnail') {
    bytes.push(0xff, 0xe0, 0x00, 0x13, 0x4a, 0x46, 0x49, 0x46, 0x00)
    bytes.push(1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0)
  } else {
    bytes.push(0xff, 0xe0, 0x00, 0x10)
    bytes.push(0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0)
  }
  if (metadata === 'exif') {
    const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]
    bytes.push(0xff, 0xe1, 0, payload.length + 2, ...payload)
  } else if (metadata === 'xmp') {
    const payload = Array.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>', (ch) =>
      ch.charCodeAt(0),
    )
    bytes.push(0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload)
  } else if (metadata === 'icc') {
    const payload = Array.from('ICC_PROFILE\0', (ch) => ch.charCodeAt(0))
    bytes.push(0xff, 0xe2, 0, payload.length + 2, ...payload)
  } else if (metadata === 'comment') {
    bytes.push(0xff, 0xfe, 0, 8, 0x74, 0x65, 0x73, 0x74, 0x21, 0x00)
  }
  bytes.push(0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00)
  bytes.push(0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00)
  bytes.push(0x12, 0x34, 0xff, 0xd9)
  return new Uint8Array(bytes)
}

function validationError(): AccountClientError {
  return new AccountClientError('VALIDATION_ERROR', 400, false)
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const originalFetch = globalThis.fetch

interface FetchCapture {
  url: string
  init: RequestInit | undefined
}

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: FetchCapture[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push({ url, init })
      return handler(url, init)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
  return calls
}

beforeEach(() => {
  globalThis.fetch = originalFetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('metadata-free JPEG validation', () => {
  test('accepts plain JFIF JPEGs and rejects metadata-bearing or malformed bytes', () => {
    expect(isMetadataFreeJpeg(jpegBytes())).toBe(true)
    for (const metadata of ['exif', 'xmp', 'icc', 'comment', 'thumbnail'] as const) {
      expect(isMetadataFreeJpeg(jpegBytes(metadata))).toBe(false)
    }
    expect(isMetadataFreeJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(false)
    expect(isMetadataFreeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false)
    const truncated = jpegBytes().slice(0, -2)
    expect(isMetadataFreeJpeg(truncated)).toBe(false)
  })
})

describe('requestAdDraft client', () => {
  test('posts bounded multipart form data with CSRF, neutral filenames and signal', async () => {
    const suggestion = {
      categoryId: 24,
      values: {
        adTitle: 'VW Passat 2015',
        adDescription: 'A valid description of the car.',
        adCity: 1,
        properties: { f31: '200' },
      },
      photoFields: ['adTitle', 'f31'],
    }
    const calls = stubFetch(() => jsonResponse(suggestion))
    const jpeg = jpegBytes()
    const controller = new AbortController()
    const photo = new File([jpeg], 'IMG_local_private.jpg', { type: 'image/jpeg' })
    const result = await requestAdDraft({
      locale: 'en',
      note: '  VW Passat 2015  ',
      photos: [photo],
      signal: controller.signal,
    })
    expect(result).toEqual(suggestion)
    expect(calls).toHaveLength(1)
    const call = calls[0]!
    expect(call.url).toBe(AD_DRAFT_API_PATH)
    expect(call.init?.method).toBe('POST')
    expect(call.init?.credentials).toBe('same-origin')
    expect(call.init?.signal).toBe(controller.signal)
    const headers = new Headers(call.init?.headers)
    expect(headers.get('x-r5-csrf')).toBe('1')
    expect(headers.get('accept')).toBe('application/json')
    expect(call.init?.body).toBeInstanceOf(FormData)
    const form = call.init?.body as FormData
    expect(form.get('locale')).toBe('en')
    expect(form.get('note')).toBe('VW Passat 2015')
    const files = form.getAll('photos')
    expect(files).toHaveLength(1)
    const sent = files[0] as File
    expect(sent.type).toBe('image/jpeg')
    expect(sent.name).toBe('photo-1.jpg')
    expect(sent.name).not.toContain('IMG_local_private')
    expect(new Uint8Array(await sent.arrayBuffer())).toEqual(jpeg)
  })

  test('supports note-only drafts with no photos', async () => {
    const calls = stubFetch(() => jsonResponse({ categoryId: 559, values: {}, photoFields: [] }))
    const result = await requestAdDraft({
      locale: 'mk',
      note: 'Продавам телефон',
      photos: [],
      signal: new AbortController().signal,
    })
    expect(result.categoryId).toBe(559)
    const form = calls[0]!.init?.body as FormData
    expect(form.getAll('photos')).toHaveLength(0)
    expect(form.get('locale')).toBe('mk')
  })

  test('rejects invalid inputs locally without fetching', async () => {
    const calls = stubFetch(() => jsonResponse({ categoryId: 1, values: {}, photoFields: [] }))
    const jpeg = jpegBytes()
    const file = (bytes = jpeg, type = 'image/jpeg', name = 'photo.jpg') =>
      new File([bytes], name, { type })
    const cases: Array<() => Promise<unknown>> = [
      () =>
        requestAdDraft({
          locale: 'en',
          note: '',
          photos: [],
          signal: new AbortController().signal,
        }),
      () =>
        requestAdDraft({
          locale: 'en',
          note: 'a'.repeat(AD_DRAFT_NOTE_MAX + 1),
          photos: [],
          signal: new AbortController().signal,
        }),
      () =>
        requestAdDraft({
          locale: 'en',
          note: '',
          photos: [file(), file(), file(), file()],
          signal: new AbortController().signal,
        }),
      () =>
        requestAdDraft({
          locale: 'en',
          note: 'Test',
          photos: [file(jpeg, 'image/png')],
          signal: new AbortController().signal,
        }),
      () =>
        requestAdDraft({
          locale: 'en',
          note: 'Test',
          photos: [file(new Uint8Array(AD_DRAFT_PHOTO_MAX_BYTES + 1))],
          signal: new AbortController().signal,
        }),
      () =>
        requestAdDraft({
          locale: 'en',
          note: 'Test',
          photos: [file(jpegBytes('exif'))],
          signal: new AbortController().signal,
        }),
      () =>
        requestAdDraft({
          locale: 'en',
          note: 'Test',
          photos: [file(new Uint8Array([1, 2, 3]))],
          signal: new AbortController().signal,
        }),
    ]
    for (const run of cases) {
      let error: unknown
      try {
        await run()
      } catch (caught) {
        error = caught
      }
      expect(error).toBeInstanceOf(AccountClientError)
      const clientError = error as AccountClientError
      expect(clientError.code).toBe(validationError().code)
      expect(clientError.status).toBe(400)
      expect(clientError.retryable).toBe(false)
    }
    expect(calls).toHaveLength(0)
  })

  test('maps server errors, network failures and invalid responses', async () => {
    stubFetch(() =>
      jsonResponse({ error: { code: 'RATE_LIMITED', message: 'Too many', retryable: true } }, 429),
    )
    let error: unknown
    try {
      await requestAdDraft({
        locale: 'en',
        note: 'Test note',
        photos: [],
        signal: new AbortController().signal,
      })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(AccountClientError)
    expect((error as AccountClientError).code).toBe('RATE_LIMITED')
    expect((error as AccountClientError).status).toBe(429)
    expect((error as AccountClientError).retryable).toBe(true)

    globalThis.fetch = (async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    error = null
    try {
      await requestAdDraft({
        locale: 'en',
        note: 'Test note',
        photos: [],
        signal: new AbortController().signal,
      })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(AccountClientError)
    expect((error as AccountClientError).code).toBe('NETWORK_ERROR')
    expect((error as AccountClientError).retryable).toBe(true)

    stubFetch(() => jsonResponse({ categoryId: 'bad', values: {}, photoFields: [] }))
    error = null
    try {
      await requestAdDraft({
        locale: 'en',
        note: 'Test note',
        photos: [],
        signal: new AbortController().signal,
      })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(AccountClientError)
    expect((error as AccountClientError).code).toBe('INVALID_RESPONSE')
  })

  test('propagates abort without fetching', async () => {
    const calls = stubFetch(() => jsonResponse({ categoryId: 1, values: {}, photoFields: [] }))
    const controller = new AbortController()
    controller.abort()
    let error: unknown
    try {
      await requestAdDraft({
        locale: 'en',
        note: 'Test note',
        photos: [],
        signal: controller.signal,
      })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(Error)
    expect(calls).toHaveLength(0)
  })
})
