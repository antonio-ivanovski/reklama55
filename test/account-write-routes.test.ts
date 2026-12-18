import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { apiApp } from '#/server/api/app'
import { clearMemoryCache } from '#/server/cache.server'
import { createAccountSession } from '#/server/services/account-session.server'

interface FakeRow {
  id_hash: string
  user_id: number
  token_ciphertext: string
  created_at: number
  expires_at: number
  last_seen_at: number
}

function createFakeD1() {
  const rows = new Map<string, FakeRow>()
  const db = {
    prepare(sql: string) {
      let args: unknown[] = []
      const statement = {
        bind(...values: unknown[]) {
          args = values
          return statement
        },
        async run() {
          if (sql.startsWith('DELETE FROM sessions WHERE expires_at')) {
            const now = Number(args[0])
            for (const [key, row] of rows) if (row.expires_at <= now) rows.delete(key)
          } else if (sql.startsWith('INSERT INTO sessions')) {
            const [idHash, userId, tokenCiphertext, createdAt, expiresAt] = args
            rows.set(String(idHash), {
              id_hash: String(idHash),
              user_id: Number(userId),
              token_ciphertext: String(tokenCiphertext),
              created_at: Number(createdAt),
              expires_at: Number(expiresAt),
              last_seen_at: Number(createdAt),
            })
          } else if (sql.startsWith('UPDATE sessions SET expires_at')) {
            const [expiresAt, lastSeenAt, idHash] = args
            const row = rows.get(String(idHash))
            if (row) {
              row.expires_at = Number(expiresAt)
              row.last_seen_at = Number(lastSeenAt)
            }
          } else if (sql.startsWith('DELETE FROM sessions WHERE user_id')) {
            const [userId, keepIdHash] = args
            for (const [key, row] of rows) {
              if (row.user_id === Number(userId) && key !== String(keepIdHash)) rows.delete(key)
            }
          } else if (sql.startsWith('DELETE FROM sessions WHERE id_hash')) {
            rows.delete(String(args[0]))
          }
          return { success: true }
        },
        async first<T>() {
          if (sql.startsWith('SELECT id_hash')) {
            const row = rows.get(String(args[0]))
            return (row ? { ...row } : null) as T | null
          }
          return null
        },
      }
      return statement
    },
  }
  return { db, rows }
}

const ORIGIN = 'https://reklama55.test'
const originalFetch = globalThis.fetch

function makeRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Request {
  const request = new Request(url, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: init.body } : {}),
  })
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return request
}

function appRequest(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  env?: Env,
): Promise<Response> {
  return Promise.resolve(apiApp.fetch(makeRequest(`${ORIGIN}${path}`, init), env))
}

function streamAppRequest(
  path: string,
  init: { method: string; headers?: Record<string, string>; chunks: Uint8Array[] },
  env: Env,
): Promise<Response> {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of init.chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  const request = new Request(`${ORIGIN}${path}`, {
    method: init.method,
    body,
    duplex: 'half',
  } as RequestInit)
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return Promise.resolve(apiApp.fetch(request, env))
}

function mutationHeaders(
  cookie?: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Origin: ORIGIN,
    'x-r5-csrf': '1',
    ...(cookie ? { Cookie: cookie } : {}),
    ...extra,
  }
}

function makeEnv(
  fake: ReturnType<typeof createFakeD1>,
  overrides: Record<string, unknown> = {},
): Env {
  return {
    DB: fake.db,
    UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides,
  } as unknown as Env
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

interface UpstreamCall {
  url: string
  method: string
  body: string | null
}

function installUpstream(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): UpstreamCall[] {
  const calls: UpstreamCall[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : null,
      })
      return handler(url, init)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
  return calls
}

const USER_PAYLOAD = {
  userID: 42,
  name: 'Test User',
  email: 'test@example.com',
  phone: '070000000',
  isEmailVerified: true,
}

function seedCookie(env: Env, token = 'upstream-write-secret-1'): Promise<string> {
  return createAccountSession(env, { userId: 42, token }).then(
    (created) => created.setCookie.split(';')[0]!,
  )
}

beforeEach(() => {
  clearMemoryCache()
  globalThis.fetch = originalFetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('account BFF write route guards', () => {
  test('requires CSRF and session for mutations and maps write/password limiter scopes', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const cookie = await seedCookie(env)
    const calls = installUpstream(() => {
      throw new Error('upstream must not be called for rejected mutations')
    })

    const missingCsrf = await appRequest(
      '/api/v1/account/profile',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          Cookie: cookie,
        },
        body: JSON.stringify({ name: 'Test User', phone: '070000000' }),
      },
      env,
    )
    expect(missingCsrf.status).toBe(403)
    expect(await missingCsrf.json()).toMatchObject({ error: { code: 'CSRF_REJECTED' } })
    expect(missingCsrf.headers.get('Cache-Control')).toBe('no-store')

    const unauthenticated = await appRequest(
      '/api/v1/account/profile',
      {
        method: 'POST',
        headers: mutationHeaders(undefined, { 'cf-connecting-ip': '203.0.113.40' }),
        body: JSON.stringify({ name: 'Test User', phone: '070000000' }),
      },
      env,
    )
    expect(unauthenticated.status).toBe(401)
    expect(await unauthenticated.json()).toMatchObject({ error: { code: 'SESSION_EXPIRED' } })
    expect(calls).toHaveLength(0)

    const keys: string[] = []
    const limitedEnv = makeEnv(fake, {
      AUTH_RATE_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          keys.push(key)
          return { success: false }
        },
      },
    })
    const writeLimited = await appRequest(
      '/api/v1/account/profile',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, { 'cf-connecting-ip': '203.0.113.41' }),
        body: '{}',
      },
      limitedEnv,
    )
    expect(writeLimited.status).toBe(429)
    expect(writeLimited.headers.get('Retry-After')).toBe('60')

    const passwordLimited = await appRequest(
      '/api/v1/account/password',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, { 'cf-connecting-ip': '203.0.113.42' }),
        body: '{}',
      },
      limitedEnv,
    )
    expect(passwordLimited.status).toBe(429)
    expect(keys).toEqual(['auth:write:203.0.113.41', 'auth:password:203.0.113.42'])
    expect(calls).toHaveLength(0)
  })

  test('profile update validates input and forwards only the session token', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const sessionToken = 'upstream-profile-secret-token'
    const cookie = await seedCookie(env, sessionToken)
    const calls = installUpstream((url) => {
      if (url.includes('/apiWeb/GetUserInfo')) {
        return jsonResponse({ status: true, errorCode: 200, values: [USER_PAYLOAD] })
      }
      if (url.includes('/apiWeb/UpdateUserInfo')) {
        return jsonResponse({
          status: true,
          errorCode: 200,
          values: [
            {
              ...USER_PAYLOAD,
              name: 'Updated Name',
              phone: '070123456',
              website: 'https://example.com',
            },
          ],
        })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'Not found' }, 404)
    })

    const invalid = await appRequest(
      '/api/v1/account/profile',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({ name: '', phone: 123 }),
      },
      env,
    )
    expect(invalid.status).toBe(400)
    const invalidBody = (await invalid.json()) as {
      error: { code: string; fields?: Record<string, string> }
    }
    expect(invalidBody.error.code).toBe('VALIDATION_ERROR')
    expect(invalidBody.error.fields?.name).toBeTruthy()
    expect(invalidBody.error.fields?.phone).toBeTruthy()
    expect(calls).toHaveLength(0)

    const updated = await appRequest(
      '/api/v1/account/profile',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({
          name: 'Updated Name',
          phone: '070123456',
          website: 'https://example.com',
          token: 'attacker-token',
        }),
      },
      env,
    )
    expect(updated.status).toBe(200)
    const updatedText = await updated.text()
    expect(updatedText).not.toContain(sessionToken)
    expect(updatedText).not.toContain('attacker-token')
    expect(JSON.parse(updatedText)).toMatchObject({
      user: {
        id: 42,
        name: 'Updated Name',
        phone: '070123456',
        website: 'https://example.com/',
      },
    })
    expect(updated.headers.get('Cache-Control')).toBe('no-store')

    const updateCall = calls.find((call) => call.url.includes('/apiWeb/UpdateUserInfo'))
    expect(updateCall?.method).toBe('POST')
    const form = new URLSearchParams(updateCall?.body ?? '')
    expect(form.get('token')).toBe(sessionToken)
    expect(form.get('name')).toBe('Updated Name')
    expect(form.get('phone')).toBe('070123456')
    expect(form.get('email')).toBe('test@example.com')
    expect(form.get('web')).toBe('https://example.com')
    expect(calls.every((call) => !(call.body ?? '').includes('attacker-token'))).toBe(true)
  })

  test('ad save uses live schema validation and path-scoped edit ids', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const sessionToken = 'upstream-ads-secret-token'
    let rejection: Record<string, unknown> | undefined
    const cookie = await seedCookie(env, sessionToken)
    const calls = installUpstream((url, init) => {
      if (url.includes('/apiWeb/GetCategories')) {
        return jsonResponse({
          status: true,
          values: [
            {
              id: 7777,
              parentId: null,
              title: 'Cars',
              rank: 1,
              hasChilds: false,
              level: 1,
            },
          ],
        })
      }
      if (url.includes('/apiWeb/GetCities')) {
        return jsonResponse({
          status: true,
          values: [
            {
              id: 1,
              parentId: null,
              name: 'Skopje',
              latitude: null,
              longitude: null,
              hasChilds: true,
            },
            {
              id: 267,
              parentId: 1,
              name: 'Centar',
              latitude: null,
              longitude: null,
              hasChilds: false,
            },
          ],
        })
      }
      if (url.includes('/apiWeb/GetPlaceAdForm')) {
        return jsonResponse({
          status: true,
          values: [
            {
              id: 1,
              controlID: 'f31',
              title: 'Brand',
              searchControlType: 1,
              isNumber: false,
              multiple: false,
              rank: 1,
              items: [{ id: 1, title: 'BMW', value: '77', parentId: 0, rank: 1 }],
            },
          ],
        })
      }
      if (url.includes('/apiWeb/AddUpdateAd')) {
        if (rejection) return jsonResponse(rejection)
        const form = new URLSearchParams(typeof init?.body === 'string' ? init.body : '')
        return jsonResponse({
          status: true,
          errorCode: 200,
          values: form.get('adId') ? [] : [{ adId: 9001 }],
        })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'Not found' }, 404)
    })

    const validAdBody = {
      categoryId: 7777,
      values: {
        adType: 'sell',
        isNew: false,
        isTrade: false,
        isSuggestPrice: false,
        showDDV: false,
        cargoReady: false,
        adTitle: 'Clean BMW',
        adDescription: 'A sufficiently long ad description.',
        adPrice: '1500',
        adCurrency: 'EUR',
        adYoutubeLink: '',
        adCity: 1,
        opstina: 267,
        lat: null,
        lng: null,
        properties: { f31: '77' },
      },
      newImages: ['upload-test-1.png'],
      removedImages: [],
      headfile: 'upload-test-1.png',
    }

    const badImage = await appRequest(
      '/api/v1/account/ads',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({ ...validAdBody, newImages: ['../evil.png'] }),
      },
      env,
    )
    expect(badImage.status).toBe(400)
    expect(await badImage.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
    expect(calls).toHaveLength(0)

    const invalidForm = await appRequest(
      '/api/v1/account/ads',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({
          ...validAdBody,
          values: { ...validAdBody.values, properties: {} },
        }),
      },
      env,
    )
    expect(invalidForm.status).toBe(400)
    const invalidFormBody = (await invalidForm.json()) as {
      error: { code: string; fields?: Record<string, string> }
    }
    expect(invalidFormBody.error.code).toBe('VALIDATION_ERROR')
    expect(invalidFormBody.error.fields?.f31).toBeTruthy()
    expect(calls.some((call) => call.url.includes('/apiWeb/GetPlaceAdForm'))).toBe(true)
    expect(calls.some((call) => call.url.includes('/apiWeb/AddUpdateAd'))).toBe(false)

    const created = await appRequest(
      '/api/v1/account/ads',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({ ...validAdBody, adId: 999, token: 'attacker-token' }),
      },
      env,
    )
    expect(created.status).toBe(200)
    expect(await created.json()).toEqual({ adId: 9001 })
    const createCall = calls.find((call) => call.url.includes('/apiWeb/AddUpdateAd'))
    const createForm = new URLSearchParams(createCall?.body ?? '')
    expect(createForm.get('token')).toBe(sessionToken)
    expect(createForm.get('categoryId')).toBe('7777')
    expect(createForm.get('adTitle')).toBe('Clean BMW')
    expect(createForm.get('adPrice')).toBe('1500')
    expect(createForm.get('f31')).toBe('77')
    expect(createForm.get('filelist')).toBe('upload-test-1.png')
    expect(createForm.get('headfile')).toBe('upload-test-1.png')
    expect(createForm.get('adId')).toBeNull()
    expect(createForm.get('token')).not.toBe('attacker-token')

    const invalidPath = await appRequest(
      '/api/v1/account/ads/0',
      {
        method: 'PUT',
        headers: mutationHeaders(cookie),
        body: JSON.stringify(validAdBody),
      },
      env,
    )
    expect(invalidPath.status).toBe(400)
    expect(await invalidPath.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })

    const edited = await appRequest(
      '/api/v1/account/ads/555',
      {
        method: 'PUT',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({ ...validAdBody, adId: 999 }),
      },
      env,
    )
    expect(edited.status).toBe(200)
    expect(await edited.json()).toEqual({ adId: 555 })
    const editCalls = calls.filter((call) => call.url.includes('/apiWeb/AddUpdateAd'))
    expect(editCalls).toHaveLength(2)
    const editForm = new URLSearchParams(editCalls[1]?.body ?? '')
    expect(editForm.get('adId')).toBe('555')
    expect(editForm.get('token')).toBe(sessionToken)

    const submit = () =>
      appRequest(
        '/api/v1/account/ads',
        {
          method: 'POST',
          headers: mutationHeaders(cookie),
          body: JSON.stringify(validAdBody),
        },
        env,
      )
    rejection = { status: false, message: 'Ве молиме верифицирајте го вашиот профил. private-text' }
    const blocked = await submit()
    expect(blocked.status).toBe(422)
    const blockedBody = await blocked.json()
    expect(blockedBody).toMatchObject({ error: { code: 'AD_VERIFICATION_REQUIRED' } })
    expect(JSON.stringify(blockedBody)).not.toContain('private-text')
    rejection = { status: false, message: 'Verify the email address on your profile' }
    expect(await (await submit()).json()).toMatchObject({ error: { code: 'AD_REJECTED' } })
    rejection = { status: true, values: [] }
    expect(await (await submit()).json()).toMatchObject({ error: { code: 'AD_UNCONFIRMED' } })
  })

  test('message routes validate conversation ids and scope writes to the session token', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const sessionToken = 'upstream-message-secret-token'
    const cookie = await seedCookie(env, sessionToken)
    const calls = installUpstream((url) => {
      if (url.includes('/apiWeb/GetUserInfo')) {
        return jsonResponse({ status: true, errorCode: 200, values: [USER_PAYLOAD] })
      }
      if (url.includes('/apiWeb/ReplyToMessage')) {
        return jsonResponse({ status: true, errorCode: 200 })
      }
      if (url.includes('/apiWeb/MarkAsRead')) {
        return jsonResponse({
          status: true,
          newMessagesForUser: 2,
          newPostedMessages: 1,
          totalNewMessages: 3,
        })
      }
      if (url.includes('/apiWeb/DeleteConversation')) {
        return jsonResponse({ status: true, errorCode: 200 })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'Not found' }, 404)
    })

    const badReply = await appRequest(
      '/api/v1/account/messages/reply',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({ conversationId: 'short', adId: 777, message: 'Hello' }),
      },
      env,
    )
    expect(badReply.status).toBe(400)
    expect(await badReply.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
    expect(calls).toHaveLength(0)

    const reply = await appRequest(
      '/api/v1/account/messages/reply',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({
          conversationId: 'conv_12345678',
          adId: 777,
          message: '  Hello there  ',
          token: 'attacker-token',
        }),
      },
      env,
    )
    expect(reply.status).toBe(200)
    expect(await reply.json()).toEqual({ ok: true })
    expect(reply.headers.get('Cache-Control')).toBe('no-store')
    const replyCall = calls.find((call) => call.url.includes('/apiWeb/ReplyToMessage'))
    const replyForm = new URLSearchParams(replyCall?.body ?? '')
    expect(replyForm.get('token')).toBe(sessionToken)
    expect(replyForm.get('conversationId')).toBe('conv_12345678')
    expect(replyForm.get('adId')).toBe('777')
    expect(replyForm.get('message')).toBe('Hello there')
    expect(replyForm.get('name')).toBe('Test User')
    expect(replyForm.get('phone')).toBe('070000000')
    expect(replyForm.get('email')).toBe('test@example.com')
    expect(calls.every((call) => !(call.body ?? '').includes('attacker-token'))).toBe(true)

    const badRead = await appRequest(
      '/api/v1/account/messages/short/read',
      { method: 'POST', headers: mutationHeaders(cookie) },
      env,
    )
    expect(badRead.status).toBe(404)
    expect(await badRead.json()).toMatchObject({ error: { code: 'MESSAGE_NOT_FOUND' } })

    const read = await appRequest(
      '/api/v1/account/messages/conv_12345678/read',
      { method: 'POST', headers: mutationHeaders(cookie) },
      env,
    )
    expect(read.status).toBe(200)
    expect(await read.json()).toEqual({ counts: { received: 2, posted: 1, total: 3 } })
    const readCall = calls.find((call) => call.url.includes('/apiWeb/MarkAsRead'))
    const readForm = new URLSearchParams(readCall?.body ?? '')
    expect(readForm.get('token')).toBe(sessionToken)
    expect(readForm.get('conversationId')).toBe('conv_12345678')

    const badDelete = await appRequest(
      '/api/v1/account/messages/short',
      { method: 'DELETE', headers: mutationHeaders(cookie) },
      env,
    )
    expect(badDelete.status).toBe(404)
    expect(await badDelete.json()).toMatchObject({ error: { code: 'MESSAGE_NOT_FOUND' } })

    const deleted = await appRequest(
      '/api/v1/account/messages/conv_12345678',
      { method: 'DELETE', headers: mutationHeaders(cookie) },
      env,
    )
    expect(deleted.status).toBe(200)
    expect(await deleted.json()).toEqual({ ok: true })
    const deleteCall = calls.find((call) => call.url.includes('/apiWeb/DeleteConversation'))
    const deleteForm = new URLSearchParams(deleteCall?.body ?? '')
    expect(deleteForm.get('token')).toBe(sessionToken)
    expect(deleteForm.get('conversationId')).toBe('conv_12345678')
  })

  test('upload rejects non-multipart, unsupported types, bad magic bytes and invalid upstream names', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const cookie = await seedCookie(env, 'upstream-upload-secret-token')
    const uploadCalls: string[] = []
    let responseBody = 'upload-valid-12345.png'
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        uploadCalls.push(url)
        return new Response(responseBody, { status: 200 })
      },
      { preconnect: () => undefined },
    ) as unknown as typeof fetch

    const wrongType = await appRequest(
      '/api/v1/account/uploads',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, { 'Content-Type': 'application/json' }),
        body: '{}',
      },
      env,
    )
    expect(wrongType.status).toBe(400)
    expect(await wrongType.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })

    const boundary = '----upload-test'
    const uploadFile = async (mime: string, bytes: Uint8Array) => {
      const encoder = new TextEncoder()
      const head = encoder.encode(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="photo"\r\nContent-Type: ${mime}\r\n\r\n`,
      )
      const tail = encoder.encode(`\r\n--${boundary}--\r\n`)
      const body = new Uint8Array(head.byteLength + bytes.byteLength + tail.byteLength)
      body.set(head, 0)
      body.set(bytes, head.byteLength)
      body.set(tail, head.byteLength + bytes.byteLength)
      return streamAppRequest(
        '/api/v1/account/uploads',
        {
          method: 'POST',
          headers: mutationHeaders(cookie, {
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
          }),
          chunks: [body],
        },
        env,
      )
    }

    const unsupported = await uploadFile('image/gif', new TextEncoder().encode('GIF89a-data'))
    expect(unsupported.status).toBe(422)
    expect(await unsupported.json()).toMatchObject({ error: { code: 'UPLOAD_FAILED' } })

    const badMagic = await uploadFile('image/png', new TextEncoder().encode('not-a-png'))
    expect(badMagic.status).toBe(422)
    expect(await badMagic.json()).toMatchObject({ error: { code: 'UPLOAD_FAILED' } })
    expect(uploadCalls).toHaveLength(0)

    responseBody = '../evil.png'
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0])
    const errorSpy = console.error
    console.error = () => undefined
    try {
      const badName = await uploadFile('image/png', pngBytes)
      expect(badName.status).toBe(502)
      const badNameText = await badName.text()
      expect(JSON.parse(badNameText)).toMatchObject({ error: { code: 'UPLOAD_FAILED' } })
      expect(badNameText).not.toContain('../evil.png')
      expect(badName.headers.get('Cache-Control')).toBe('no-store')
    } finally {
      console.error = errorSpy
    }
    expect(uploadCalls).toHaveLength(1)
    expect(fake.rows.size).toBe(1)
  })
})
