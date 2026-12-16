import { afterEach, describe, expect, test } from 'bun:test'

import { cachedJson, clearMemoryCache } from '#/server/cache.server'

afterEach(() => {
  clearMemoryCache()
})

describe('cachedJson single-flight', () => {
  test('coalesces concurrent cold loads for the same key', async () => {
    clearMemoryCache()
    let loads = 0
    let release: (value: number) => void = () => undefined
    const gate = new Promise<number>((resolve) => {
      release = resolve
    })
    const load = async (): Promise<number> => {
      loads += 1
      return await gate
    }

    const first = cachedJson('single-flight:coalesce', 60, load)
    const second = cachedJson('single-flight:coalesce', 60, load)
    const third = cachedJson('single-flight:coalesce', 60, load)

    await Promise.resolve()
    await Promise.resolve()
    expect(loads).toBe(1)

    release(42)
    expect(await Promise.all([first, second, third])).toEqual([42, 42, 42])
    expect(loads).toBe(1)

    // The resolved value stays cached in memory and does not reload.
    expect(await cachedJson('single-flight:coalesce', 60, load)).toBe(42)
    expect(loads).toBe(1)
  })

  test('keeps different keys independent and retries after a failed load', async () => {
    clearMemoryCache()
    let attempts = 0
    const failing = async (): Promise<string> => {
      attempts += 1
      throw new Error('upstream down')
    }

    const results = await Promise.allSettled([
      cachedJson('single-flight:failure', 60, failing),
      cachedJson('single-flight:failure', 60, failing),
    ])
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected'])
    expect(attempts).toBe(1)

    const recovered = await cachedJson('single-flight:failure', 60, async () => 'ok')
    expect(recovered).toBe('ok')
    expect(attempts).toBe(1)

    let otherLoads = 0
    const [a, b] = await Promise.all([
      cachedJson('single-flight:a', 60, async () => {
        otherLoads += 1
        return 'a'
      }),
      cachedJson('single-flight:b', 60, async () => {
        otherLoads += 1
        return 'b'
      }),
    ])
    expect([a, b]).toEqual(['a', 'b'])
    expect(otherLoads).toBe(2)
  })
})
